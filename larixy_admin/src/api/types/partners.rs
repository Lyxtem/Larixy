// SPDX-License-Identifier: AGPL-3.0-or-later

use serde::{Deserialize, Serialize};

pub struct PartnerSocialLink {
    pub platform: String,
    pub url: String,
}

pub struct PartnerMetricsSnapshot {
    pub member_count: u64,
    pub guild_age_days: u64,
    pub weekly_joins: Vec<u64>,
    pub retention_percent: Option<f64>,
    pub retention_cohort_size: u64,
}

pub struct PartnerApplication {
    pub guild_id: String,
    pub guild_name: String,
    pub guild_icon: Option<String>,
    pub guild_owner_id: String,
    pub guild_owner_username: Option<String>,
    pub guild_owner_global_name: Option<String>,
    pub guild_owner_discriminator: Option<String>,
    pub guild_member_count: u64,
    pub community_type: i32,
    pub about: String,
    pub website: Option<String>,
    pub social_links: Vec<PartnerSocialLink>,
    pub why_partner: String,
    pub metrics_snapshot: Option<PartnerMetricsSnapshot>,
    pub applied_at: String,
    pub reviewed_at: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct PartnerApplicationResponse {
    #[serde(flatten)]
    pub data: serde_json::Value,
}
