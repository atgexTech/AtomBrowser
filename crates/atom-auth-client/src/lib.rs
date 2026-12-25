use reqwest::{Client, Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone)]
pub struct AuthClient {
    base_url: String,
    http: Client,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct AccountUser {
    pub id: String,
    pub email: String,
    pub created_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct AccountSession {
    pub access_token: String,
    pub refresh_token: String,
    pub token_type: String,
    pub expires_in: u64,
    pub user: AccountUser,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ApiError {
    pub code: String,
    pub error: String,
    pub status: u16,
}

#[derive(Serialize)]
struct Credentials<'a> {
    email: &'a str,
    password: &'a str,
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

    pub async fn register(&self, email: &str, password: &str) -> Result<AccountSession, ApiError> {
        self.post("/v1/auth/register", &Credentials { email, password }, None)
            .await
    }

    pub async fn login(&self, email: &str, password: &str) -> Result<AccountSession, ApiError> {
        self.post("/v1/auth/login", &Credentials { email, password }, None)
            .await
    }

    pub async fn refresh(&self, refresh_token: &str) -> Result<AccountSession, ApiError> {
        self.post(
            "/v1/auth/refresh",
            &serde_json::json!({"refresh_token": refresh_token}),
            None,
        )
        .await
    }

    pub async fn account(&self, access_token: &str) -> Result<AccountUser, ApiError> {
        self.request(Method::GET, "/v1/account", None, Some(access_token))
            .await
    }

    pub async fn logout(&self, access_token: &str) -> Result<(), ApiError> {
        let _: Value = self
            .request(
                Method::POST,
                "/v1/auth/logout",
                Some(serde_json::json!({})),
                Some(access_token),
            )
            .await?;
        Ok(())
    }

    async fn post<T: Serialize, R: for<'de> Deserialize<'de>>(
        &self,
        path: &str,
        body: &T,
        token: Option<&str>,
    ) -> Result<R, ApiError> {
        let body = serde_json::to_value(body).map_err(|_| ApiError {
            code: "invalid_request".into(),
            error: "Could not encode account request".into(),
            status: 0,
        })?;
        self.request(Method::POST, path, Some(body), token).await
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
            error: "Could not connect to the Atgex account service".into(),
            status: 0,
        })?;
        decode(response).await
    }
}

async fn decode<T: for<'de> Deserialize<'de>>(response: reqwest::Response) -> Result<T, ApiError> {
    let status = response.status();
    let bytes = response.bytes().await.map_err(|_| ApiError {
        code: "invalid_response".into(),
        error: "Account service returned an unreadable response".into(),
        status: status.as_u16(),
    })?;
    if !status.is_success() {
        let mut error: ApiError = serde_json::from_slice(&bytes).unwrap_or(ApiError {
            code: "request_failed".into(),
            error: "Account request failed".into(),
            status: status.as_u16(),
        });
        error.status = status.as_u16();
        return Err(error);
    }
    if status == StatusCode::NO_CONTENT {
        return serde_json::from_value(Value::Null).map_err(|_| ApiError {
            code: "invalid_response".into(),
            error: "Account service returned an unexpected response".into(),
            status: status.as_u16(),
        });
    }
    serde_json::from_slice(&bytes).map_err(|_| ApiError {
        code: "invalid_response".into(),
        error: "Account service returned invalid JSON".into(),
        status: status.as_u16(),
    })
}
