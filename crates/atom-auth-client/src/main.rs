use atom_auth_client::{AccountUser, AuthClient};
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{self, Read};

#[derive(Deserialize)]
struct Input {
    base_url: String,
    operation: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
    password: String,
    #[serde(default)]
    display_name: String,
    #[serde(default)]
    access_token: String,
    #[serde(default)]
    app_id: String,
    #[serde(default)]
    key: String,
    #[serde(default)]
    value: Option<Value>,
    #[serde(default)]
    plan_id: String,
    #[serde(default = "default_interval")]
    interval: String,
    #[serde(default)]
    success_url: String,
    #[serde(default)]
    cancel_url: String,
    #[serde(default)]
    idempotency_key: String,
    #[serde(default)]
    at_period_end: bool,
    #[serde(default)]
    checkout_id: String,
}

#[tokio::main]
async fn main() {
    let result = run()
        .await
        .unwrap_or_else(|error| json!({"ok":false,"code":"client_error","error":error}));
    println!("{}", result);
}

async fn run() -> Result<Value, String> {
    let mut input = Vec::new();
    io::stdin()
        .read_to_end(&mut input)
        .map_err(|_| "Could not read request".to_owned())?;
    let request: Input =
        serde_json::from_slice(&input).map_err(|_| "Invalid request from browser".to_owned())?;
    let client = AuthClient::new(request.base_url)?;
    let response = match request.operation.as_str() {
        "register" => client
            .register(&request.display_name, &request.email, &request.password)
            .await
            .map(|value| serde_json::to_value(value).unwrap()),
        "login" => client
            .login(&request.email, &request.password)
            .await
            .map(|value| serde_json::to_value(value).unwrap()),
        "account" => client
            .account(&request.access_token)
            .await
            .map(|value: AccountUser| serde_json::to_value(value).unwrap()),
        "dataGet" => client.account_data(&request.access_token).await,
        "dataPut" => match request.value.as_ref() {
            Some(value) => {
                client
                    .put_account_data(&request.access_token, &request.app_id, &request.key, value)
                    .await
            }
            None => return Err("Account data value is missing".into()),
        },
        "dataDelete" => {
            client
                .delete_account_data(&request.access_token, &request.app_id, &request.key)
                .await
        }
        "billingPlans" => client.atombrowser_plans().await,
        "billingSubscription" => client.atombrowser_subscription(&request.access_token).await,
        "billingCheckout" => {
            if request.idempotency_key.len() < 8 || request.idempotency_key.len() > 128 {
                return Err("Invalid checkout idempotency key".into());
            }
            client
                .atombrowser_checkout(
                    &request.access_token,
                    &request.plan_id,
                    &request.interval,
                    &request.success_url,
                    &request.cancel_url,
                    &request.idempotency_key,
                )
                .await
        }
        "billingCancel" => {
            client
                .atombrowser_cancel(&request.access_token, request.at_period_end)
                .await
        }
        "billingPortal" => {
            client
                .atombrowser_billing_portal(&request.access_token)
                .await
        }
        "billingTestDetails" => {
            client
                .atombrowser_test_checkout(&request.access_token, &request.checkout_id, false)
                .await
        }
        "billingTestComplete" => {
            client
                .atombrowser_test_checkout(&request.access_token, &request.checkout_id, true)
                .await
        }
        "logout" => client
            .logout(&request.access_token)
            .await
            .map(|_| json!({"logged_out":true})),
        _ => return Err("Unsupported account operation".into()),
    };
    Ok(match response {
        Ok(data) => json!({"ok":true,"data":data}),
        Err(error) => {
            json!({"ok":false,"code":error.code,"error":error.error,"status":error.status})
        }
    })
}

fn default_interval() -> String {
    "month".into()
}
