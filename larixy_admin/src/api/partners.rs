// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::api::generated::float_to_u64;

use crate::api::generated::{snowflake, types as generated_types};

use super::client::{AdminApiClient, ApiError, ApiResult};
use super::types::{
    PartnerApplication, PartnerApplicationResponse, PartnerMetricsSnapshot, PartnerSocialLink,
};

impl AdminApiClient {
    pub async fn list_pending_partner_applications(&self) -> ApiResult<Vec<PartnerApplication>> {
        let response = self
            .generated()
            .list_admin_partner_program_applications()
            .await
            .map_err(|e| self.generated_error(e))?;
        Vec::from(response.into_inner())
            .into_iter()
            .map(partner_application)
            .collect()
    }

    pub async fn list_partner_program_partners(&self) -> ApiResult<Vec<PartnerApplication>> {
        let response = self
            .generated()
            .list_admin_partner_program_partners()
            .await
            .map_err(|e| self.generated_error(e))?;
        Vec::from(response.into_inner())
            .into_iter()
            .map(partner_application)
            .collect()
    }

    pub async fn approve_partner_application(
        &self,
        guild_id: &str,
        reason: Option<&str>,
    ) -> ApiResult<PartnerApplicationResponse> {
        let guild_id = snowflake(guild_id);
        let body = generated_types::PartnerAdminApplicationUpdateRequest::Approved {
            reason: reason
                .map(generated_types::PartnerReviewReason::try_from)
                .transpose()
                .map_err(|e| ApiError::Parse(e.to_string()))?,
        };
        let response = self
            .generated()
            .update_admin_partner_program_application(&guild_id, &body)
            .await
            .map_err(|e| self.generated_error(e))?;
        self.generated_value(response.into_inner())
    }

    pub async fn reject_partner_application(
        &self,
        guild_id: &str,
        reason: &str,
    ) -> ApiResult<PartnerApplicationResponse> {
        let guild_id = snowflake(guild_id);
        let body = generated_types::PartnerAdminApplicationUpdateRequest::Rejected {
            reason: generated_types::PartnerRejectionReason::try_from(reason)
                .map_err(|e| ApiError::Parse(e.to_string()))?,
        };
        let response = self
            .generated()
            .update_admin_partner_program_application(&guild_id, &body)
            .await
            .map_err(|e| self.generated_error(e))?;
        self.generated_value(response.into_inner())
    }
}

fn partner_application(
    app: generated_types::PartnerAdminApplicationResponse,
) -> ApiResult<PartnerApplication> {
    Ok(PartnerApplication {
        guild_id: String::from(app.guild_id),
        guild_name: app.guild_name,
        guild_icon: app.guild_icon,
        guild_owner_id: String::from(app.guild_owner_id),
        guild_owner_username: app.guild_owner_username,
        guild_owner_global_name: app.guild_owner_global_name,
        guild_owner_discriminator: app.guild_owner_discriminator,
        guild_member_count: float_to_u64(app.guild_member_count, "guild_member_count")?,
        community_type: float_to_i32(app.community_type, "community_type")?,
        about: app.about,
        website: app.website,
        social_links: app
            .social_links
            .into_iter()
            .map(|link| PartnerSocialLink {
                platform: link.platform.to_string(),
                url: link.url.to_string(),
            })
            .collect(),
        why_partner: app.why_partner,
        metrics_snapshot: app
            .metrics_snapshot
            .as_ref()
            .map(|snapshot| metrics_snapshot(snapshot))
            .transpose()?,
        applied_at: app.applied_at,
        reviewed_at: app.reviewed_at,
    })
}

fn metrics_snapshot(
    snapshot: &generated_types::PartnerMetricsSnapshotSchema,
) -> ApiResult<PartnerMetricsSnapshot> {
    Ok(PartnerMetricsSnapshot {
        member_count: float_to_u64(snapshot.member_count, "member_count")?,
        guild_age_days: float_to_u64(snapshot.guild_age_days, "guild_age_days")?,
        weekly_joins: snapshot
            .weekly_joins
            .iter()
            .map(|joins| float_to_u64(*joins, "weekly_joins"))
            .collect::<ApiResult<Vec<u64>>>()?,
        retention_percent: snapshot.retention_percent,
        retention_cohort_size: float_to_u64(
            snapshot.retention_cohort_size,
            "retention_cohort_size",
        )?,
    })
}

fn float_to_i32(value: f64, field: &str) -> ApiResult<i32> {
    let parsed = crate::api::generated::number_to_u64(value, field).map_err(ApiError::Parse)?;
    i32::try_from(parsed).map_err(|_| ApiError::Parse(format!("{field} is out of range: {value}")))
}
