// SPDX-License-Identifier: AGPL-3.0-or-later

use reqwest::Method;

use super::client::{AdminApiClient, ApiResult};
use super::types::{CreatorCodeMarkPaidResponse, CreatorCodesResponse};

impl AdminApiClient {
    pub async fn list_creator_codes(&self) -> ApiResult<CreatorCodesResponse> {
        self.get("/admin/creator-codes", None).await
    }

    pub async fn upsert_creator_code(
        &self,
        code: &str,
        owner_user_id: &str,
        commission_percent: Option<f64>,
    ) -> ApiResult<()> {
        let mut body = serde_json::json!({
            "code": code,
            "owner_user_id": owner_user_id,
        });
        if let Some(percent) = commission_percent {
            body["commission_percent"] = if percent.fract() == 0.0 {
                serde_json::json!(percent as i64)
            } else {
                serde_json::json!(percent)
            };
        }
        self.send_void(Method::POST, "/admin/creator-codes", Some(&body), None)
            .await
    }

    pub async fn deactivate_creator_code(&self, code: &str) -> ApiResult<()> {
        let path = format!(
            "/admin/creator-codes/{}/deactivate",
            urlencoding::encode(code)
        );
        self.send_void::<serde_json::Value>(Method::POST, &path, None, None)
            .await
    }

    pub async fn mark_creator_code_paid(
        &self,
        code: &str,
    ) -> ApiResult<CreatorCodeMarkPaidResponse> {
        let path = format!(
            "/admin/creator-codes/{}/mark-paid",
            urlencoding::encode(code)
        );
        self.send::<CreatorCodeMarkPaidResponse, serde_json::Value>(
            Method::POST,
            &path,
            None,
            None,
        )
        .await
    }
}
