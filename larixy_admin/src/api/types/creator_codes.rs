// SPDX-License-Identifier: AGPL-3.0-or-later

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct CreatorCode {
    pub code: String,
    pub owner_user_id: String,
    #[serde(default)]
    pub commission_percent: f64,
    #[serde(default)]
    pub active: bool,
    #[serde(default)]
    pub attributed_purchases: i64,
    #[serde(default)]
    pub pending_cents: i64,
    #[serde(default)]
    pub paid_cents: i64,
    #[serde(default)]
    pub total_cents: i64,
    #[serde(default)]
    pub available_cents: i64,
    #[serde(default)]
    pub processing_cents: i64,
    #[serde(default)]
    pub next_available_at: Option<String>,
    #[serde(default)]
    pub payout_eligible: bool,
    #[serde(default)]
    pub payout_method: Option<String>,
    #[serde(default)]
    pub paypal_email: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct CreatorCodesResponse {
    #[serde(default)]
    pub codes: Vec<CreatorCode>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct CreatorCodeMarkPaidResponse {
    #[serde(default)]
    pub marked_paid: Option<serde_json::Value>,
}
