use reqwest::{Client, Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone)]
pub struct AuthClient {
    base_url: String,
    http: Client,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountUser {
    pub id: String,
    pub email: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountSession {
    pub access_token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refresh_token: Option<String>,
    pub token_type: String,
    pub expires_in: u64,
    pub user: AccountUser,
}

#[derive(Clone, Debug, Serialize)]
pub struct ApiError {
    pub code: String,
    pub error: String,
    pub status: u16,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AuthRequest<'a> {
    email: &'a str,
    password: &'a str,
    client_type: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    display_name: Option<&'a str>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AuthResponse {
    #[serde(default)]
    access_token: Option<String>,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    token_type: Option<String>,
    #[serde(default)]
    expires_in: Option<u64>,
    #[serde(default)]
    user: Option<AccountUser>,
}

#[derive(Deserialize)]
struct ErrorEnvelope {
    error: ErrorDetail,
}

#[derive(Deserialize)]
struct ErrorDetail {
    code: String,
    message: String,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum MeResponse {
    Direct(AccountUser),
    Wrapped { user: AccountUser },
}

impl AuthClient {
    pub fn new(base_url: impl Into<String>) -> Result<Self, String> {
        let base_url = base_url.into().trim_end_matches('/').to_owned();
        let parsed = reqwest::Url::parse(&base_url).map_err(|_| "Invalid account API URL")?;
        let local = matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "::1"));
        if parsed.username() != ""
            || parsed.password().is_some()
            || parsed.query().is_some()
            || parsed.fragment().is_some()
            || !(parsed.scheme() == "https" || (parsed.scheme() == "http" && local))
        {
            return Err("Account API must use HTTPS, except localhost during development".into());
        }
        let http = Client::builder()
            .https_only(parsed.scheme() == "https")
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(std::time::Duration::from_secs(8))
            .timeout(std::time::Duration::from_secs(20))
            .build()
            .map_err(|_| "Could not initialize secure HTTP client")?;
        Ok(Self { base_url, http })
    }

    pub async fn register(
        &self,
        display_name: &str,
        email: &str,
        password: &str,
    ) -> Result<AccountSession, ApiError> {
        let response: AuthResponse = self
            .post(
                "/api/v1/auth/register",
                &AuthRequest {
                    email,
                    password,
                    client_type: "app",
                    display_name: Some(display_name.trim()),
                },
            )
            .await?;

        if let Some(session) = self.session_from_response(response).await? {
            return Ok(session);
        }

        // Some Identity deployments return only the created user from register.
        // Complete the native flow with the documented app login response.
        self.login(email, password).await
    }

    pub async fn login(&self, email: &str, password: &str) -> Result<AccountSession, ApiError> {
        let response: AuthResponse = self
            .post(
                "/api/v1/auth/login",
                &AuthRequest {
                    email,
                    password,
                    client_type: "app",
                    display_name: None,
                },
            )
            .await?;
        self.session_from_response(response)
            .await?
            .ok_or_else(|| invalid_response("Account service did not return an access token", 200))
    }

    pub async fn account(&self, access_token: &str) -> Result<AccountUser, ApiError> {
        let response: MeResponse = self
            .request(Method::GET, "/api/v1/me", None, Some(access_token))
            .await?;
        Ok(match response {
            MeResponse::Direct(user) | MeResponse::Wrapped { user } => user,
        })
    }

    pub async fn logout(&self, access_token: &str) -> Result<(), ApiError> {
        let _: Value = self
            .request(
                Method::POST,
                "/api/v1/auth/logout",
                Some(serde_json::json!({})),
                Some(access_token),
            )
            .await?;
        Ok(())
    }

    async fn session_from_response(
        &self,
        response: AuthResponse,
    ) -> Result<Option<AccountSession>, ApiError> {
        let Some(access_token) = response.access_token else {
            return Ok(None);
        };
        let expires_in = response
            .expires_in
            .ok_or_else(|| invalid_response("Account service did not return expiresIn", 200))?;
        let token_type = response.token_type.unwrap_or_else(|| "Bearer".into());
        if !token_type.eq_ignore_ascii_case("bearer") {
            return Err(invalid_response("Unsupported account token type", 200));
        }
        let user = match response.user {
            Some(user) => user,
            None => self.account(&access_token).await?,
        };
        Ok(Some(AccountSession {
            access_token,
            refresh_token: response.refresh_token,
            token_type,
            expires_in,
            user,
        }))
    }

    async fn post<T: Serialize, R: for<'de> Deserialize<'de>>(
        &self,
        path: &str,
        body: &T,
    ) -> Result<R, ApiError> {
        let body = serde_json::to_value(body)
            .map_err(|_| invalid_response("Could not encode account request", 0))?;
        self.request(Method::POST, path, Some(body), None).await
    }

    async fn request<R: for<'de> Deserialize<'de>>(
        &self,
        method: Method,
        path: &str,
        body: Option<Value>,
        token: Option<&str>,
    ) -> Result<R, ApiError> {
        let mut request = self
            .http
            .request(method, format!("{}{}", self.base_url, path));
        if let Some(value) = body {
            request = request.json(&value);
        }
        if let Some(value) = token {
            request = request.bearer_auth(value);
        }
        let response = request.send().await.map_err(|_| ApiError {
            code: "network_error".into(),
            error: "Could not connect to Atgex Identity".into(),
            status: 0,
        })?;
        decode(response).await
    }
}

fn invalid_response(message: &str, status: u16) -> ApiError {
    ApiError {
        code: "invalid_response".into(),
        error: message.into(),
        status,
    }
}

async fn decode<T: for<'de> Deserialize<'de>>(response: reqwest::Response) -> Result<T, ApiError> {
    let status = response.status();
    let bytes = response.bytes().await.map_err(|_| {
        invalid_response(
            "Account service returned an unreadable response",
            status.as_u16(),
        )
    })?;
    if !status.is_success() {
        let error = serde_json::from_slice::<ErrorEnvelope>(&bytes)
            .map(|body| ApiError {
                code: body.error.code,
                error: body.error.message,
                status: status.as_u16(),
            })
            .unwrap_or_else(|_| ApiError {
                code: "request_failed".into(),
                error: "Account request failed".into(),
                status: status.as_u16(),
            });
        return Err(error);
    }
    if status == StatusCode::NO_CONTENT {
        return serde_json::from_value(Value::Null).map_err(|_| {
            invalid_response(
                "Account service returned an unexpected response",
                status.as_u16(),
            )
        });
    }
    serde_json::from_slice(&bytes)
        .map_err(|_| invalid_response("Account service returned invalid JSON", status.as_u16()))
}
