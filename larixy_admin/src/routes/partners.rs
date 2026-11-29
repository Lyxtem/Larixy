// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    api::client::{AdminApiClient, ApiResult, ApiResultExt},
    config::AdminConfig,
    middleware::{
        auth::AuthContext,
        csrf::CsrfToken,
        flash::{self, FlashData},
    },
    state::AppState,
    templates,
    utils::forms::clean_string,
};
use axum::{
    Form, Router,
    extract::{FromRequest, Query, Request, State},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
};
use serde::Deserialize;

#[derive(Deserialize)]
struct PartnerQuery {
    tab: Option<String>,
}

#[derive(Deserialize)]
struct PartnerActionForm {
    #[serde(default)]
    _csrf: Option<String>,
    #[serde(default)]
    guild_id: Option<String>,
    #[serde(default)]
    reason: Option<String>,
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/partners", get(partners_page))
        .route("/partners/approve", post(partner_approve))
        .route("/partners/reject", post(partner_reject))
}

async fn partners_page(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    csrf: axum::Extension<CsrfToken>,
    Query(query): Query<PartnerQuery>,
) -> Response {
    let config = state.config();
    let tab = match query.tab.as_deref() {
        Some("partners") => "partners",
        _ => "pending",
    };
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let (pending, partners, load_error) = if tab == "pending" {
        match client.list_pending_partner_applications().await {
            Ok(pending) => (Some(pending), None, None),
            Err(error) => {
                tracing::warn!(%error, "admin API request failed: load pending partner applications");
                (
                    None,
                    None,
                    Some("No se pudieron cargar las solicitudes Partner pendientes.".to_owned()),
                )
            }
        }
    } else {
        match client.list_partner_program_partners().await {
            Ok(partners) => (None, Some(partners), None),
            Err(error) => {
                tracing::warn!(%error, "admin API request failed: load partner program partners");
                (
                    None,
                    None,
                    Some("No se pudieron cargar los servidores Partner.".to_owned()),
                )
            }
        }
    };
    let markup = templates::pages::partners::partners_page(
        config,
        &auth.0,
        tab,
        &csrf.0.0,
        pending.as_deref(),
        partners.as_deref(),
        load_error.as_deref(),
    );
    Html(markup.into_string()).into_response()
}

async fn partner_approve(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    request: Request,
) -> Response {
    let config = state.config();
    let (form, guild_id) =
        match partner_form(&state, request, "failed to parse partner approve form").await {
            Ok(value) => value,
            Err(response) => return *response,
        };
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let reason = clean_string(form.reason.as_deref().unwrap_or(""));
    let result = client
        .approve_partner_application(&guild_id, reason.as_deref())
        .await;
    finish_partner(
        config,
        result,
        "approve partner application",
        "Solicitud Partner aprobada",
        "No se pudo aprobar la solicitud Partner",
        "pending",
    )
}

async fn partner_reject(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    request: Request,
) -> Response {
    let config = state.config();
    let (form, guild_id) =
        match partner_form(&state, request, "failed to parse partner reject form").await {
            Ok(value) => value,
            Err(response) => return *response,
        };
    let reason = form.reason.as_deref().unwrap_or("").trim();
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let result = client.reject_partner_application(&guild_id, reason).await;
    finish_partner(
        config,
        result,
        "reject partner application",
        "Solicitud Partner rechazada",
        "No se pudo rechazar la solicitud Partner",
        "pending",
    )
}

async fn partner_form(
    state: &AppState,
    request: Request,
    log_label: &str,
) -> Result<(PartnerActionForm, String), Box<Response>> {
    let config = state.config();
    let target = format!("{}/partners", config.base_path);
    let form = match Form::<PartnerActionForm>::from_request(request, state).await {
        Ok(Form(form)) => form,
        Err(error) => {
            tracing::warn!(%error, "{log_label}");
            return Err(Box::new(flash::redirect_error(
                config,
                &target,
                "Datos de formulario no válidos",
            )));
        }
    };
    let Some(guild_id) = clean_string(form.guild_id.as_deref().unwrap_or("")) else {
        return Err(Box::new(flash::redirect_error(
            config,
            &target,
            "Falta el ID del servidor",
        )));
    };
    Ok((form, guild_id))
}

fn finish_partner<T>(
    config: &AdminConfig,
    result: ApiResult<T>,
    log_label: &str,
    ok_msg: &str,
    err_msg: &str,
    tab: &str,
) -> Response {
    let data = if result.log_error(log_label).is_some() {
        FlashData::success(ok_msg)
    } else {
        FlashData::error(err_msg)
    };
    flash::redirect_with_flash(
        &format!("{}/partners?tab={tab}", config.base_path),
        data,
        config.secure_cookies(),
    )
}
