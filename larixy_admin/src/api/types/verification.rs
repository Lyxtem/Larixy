// SPDX-License-Identifier: AGPL-3.0-or-later

use serde::{Deserialize, Serialize};

pub struct VerificationSocialLink {
    pub platform: String,
    pub url: String,
}

pub struct VerificationGuildApplication {
    pub guild_id: String,
    pub status: String,
    pub entity_type: i32,
    pub entity_name: String,
    pub about: String,
    pub audience: String,
    pub website: Option<String>,
    pub social_links: Vec<VerificationSocialLink>,
    pub applied_at: String,
    pub reviewed_at: Option<String>,
    pub review_reason: Option<String>,
    pub guild_name: String,
    pub guild_icon: Option<String>,
    pub guild_owner_id: String,
    pub guild_owner_username: Option<String>,
    pub guild_owner_global_name: Option<String>,
    pub guild_owner_discriminator: Option<String>,
    pub guild_member_count: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct VerificationApplicationResponse {
    #[serde(flatten)]
    pub data: serde_json::Value,
}
