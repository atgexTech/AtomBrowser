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
    access_token: String,
    #[serde(default)]
    refresh_token: String,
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
            .register(&request.email, &request.password)
            .await
            .map(|value| serde_json::to_value(value).unwrap()),
        "login" => client
            .login(&request.email, &request.password)
            .await
            .map(|value| serde_json::to_value(value).unwrap()),
        "refresh" => client
            .refresh(&request.refresh_token)
            .await
            .map(|value| serde_json::to_value(value).unwrap()),
        "account" => client
            .account(&request.access_token)
            .await
            .map(|value: AccountUser| serde_json::to_value(value).unwrap()),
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
