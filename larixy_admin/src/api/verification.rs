// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::api::generated::float_to_u64;

use crate::api::generated::{snowflake, types as generated_types};

use super::client::{AdminApiClient, ApiError, ApiResult};
use super::types::{
    VerificationApplicationResponse, VerificationGuildApplication, VerificationSocialLink,
};

impl AdminApiClient {
    pub async fn list_pending_verification_applications(
        &self,
    ) -> ApiResult<Vec<VerificationGuildApplication>> {
        let response = self
            .generated()
            .list_admin_verification_applications()
            .await
            .map_err(|e| self.generated_error(e))?;
        Vec::from(response.into_inner())
            .into_iter()
            .map(verification_application)
            .collect()
    }

    pub async fn approve_verification_application(
        &self,
        guild_id: &str,
        reason: Option<&str>,
    ) -> ApiResult<VerificationApplicationResponse> {
        let guild_id = snowflake(guild_id);
        let body = generated_types::VerificationAdminApplicationUpdateRequest::Approved {
            reason: reason
                .map(generated_types::VerificationReviewReason::try_from)
                .transpose()
                .map_err(|e| ApiError::Parse(e.to_string()))?,
        };
        let response = self
            .generated()
            .update_admin_verification_application(&guild_id, &body)
            .await
            .map_err(|e| self.generated_error(e))?;
        self.generated_value(response.into_inner())
    }

    pub async fn reject_verification_application(
        &self,
        guild_id: &str,
        reason: &str,
    ) -> ApiResult<VerificationApplicationResponse> {
        let guild_id = snowflake(guild_id);
        let body = generated_types::VerificationAdminApplicationUpdateRequest::Rejected {
            reason: generated_types::VerificationRejectionReason::try_from(reason)
                .map_err(|e| ApiError::Parse(e.to_string()))?,
        };
        let response = self
            .generated()
            .update_admin_verification_application(&guild_id, &body)
            .await
            .map_err(|e| self.generated_error(e))?;
        self.generated_value(response.into_inner())
    }
}

fn verification_application(
    app: generated_types::VerificationAdminGuildApplicationResponse,
) -> ApiResult<VerificationGuildApplication> {
    Ok(VerificationGuildApplication {
        guild_id: String::from(app.guild_id),
        status: app.status,
        entity_type: float_to_i32(app.entity_type, "entity_type")?,
        entity_name: app.entity_name,
        about: app.about,
        audience: app.audience,
        website: app.website,
        social_links: app
            .social_links
            .into_iter()
            .map(|link| VerificationSocialLink {
                platform: link.platform.to_string(),
                url: link.url.to_string(),
            })
            .collect(),
        applied_at: app.applied_at,
        reviewed_at: app.reviewed_at,
        review_reason: app.review_reason,
        guild_name: app.guild_name,
        guild_icon: app.guild_icon,
        guild_owner_id: String::from(app.guild_owner_id),
        guild_owner_username: app.guild_owner_username,
        guild_owner_global_name: app.guild_owner_global_name,
        guild_owner_discriminator: app.guild_owner_discriminator,
        guild_member_count: float_to_u64(app.guild_member_count, "guild_member_count")?,
    })
}

fn float_to_i32(value: f64, field: &str) -> ApiResult<i32> {
    let parsed = crate::api::generated::number_to_u64(value, field).map_err(ApiError::Parse)?;
    i32::try_from(parsed).map_err(|_| ApiError::Parse(format!("{field} is out of range: {value}")))
}
