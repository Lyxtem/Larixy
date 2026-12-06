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
    extract::{FromRequest, Request, State},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
};
use serde::Deserialize;

#[derive(Deserialize)]
struct VerificationActionForm {
    #[serde(default)]
    _csrf: Option<String>,
    #[serde(default)]
    guild_id: Option<String>,
    #[serde(default)]
    reason: Option<String>,
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/verification", get(verification_page))
        .route("/verification/approve", post(verification_approve))
        .route("/verification/reject", post(verification_reject))
}

async fn verification_page(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    csrf: axum::Extension<CsrfToken>,
) -> Response {
    let config = state.config();
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let (pending, load_error) = match client.list_pending_verification_applications().await {
        Ok(pending) => (Some(pending), None),
        Err(error) => {
            tracing::warn!(%error, "admin API request failed: load pending verification applications");
            (
                None,
                Some("No se pudieron cargar las solicitudes de verificación pendientes.".to_owned()),
            )
        }
    };
    let markup = templates::pages::verification::verification_page(
        config,
        &auth.0,
        &csrf.0.0,
        pending.as_deref(),
        load_error.as_deref(),
    );
    Html(markup.into_string()).into_response()
}

async fn verification_approve(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    request: Request,
) -> Response {
    let config = state.config();
    let (form, guild_id) =
        match verification_form(&state, request, "failed to parse verification approve form")
            .await
        {
            Ok(value) => value,
            Err(response) => return *response,
        };
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let reason = clean_string(form.reason.as_deref().unwrap_or(""));
    let result = client
        .approve_verification_application(&guild_id, reason.as_deref())
        .await;
    finish_verification(
        config,
        result,
        "approve verification application",
        "Solicitud de verificación aprobada",
        "No se pudo aprobar la solicitud de verificación",
    )
}

async fn verification_reject(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    request: Request,
) -> Response {
    let config = state.config();
    let (form, guild_id) =
        match verification_form(&state, request, "failed to parse verification reject form").await {
            Ok(value) => value,
            Err(response) => return *response,
        };
    let reason = form.reason.as_deref().unwrap_or("").trim();
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let result = client
        .reject_verification_application(&guild_id, reason)
        .await;
    finish_verification(
        config,
        result,
        "reject verification application",
        "Solicitud de verificación rechazada",
        "No se pudo rechazar la solicitud de verificación",
    )
}

async fn verification_form(
    state: &AppState,
    request: Request,
    log_label: &str,
) -> Result<(VerificationActionForm, String), Box<Response>> {
    let config = state.config();
    let target = format!("{}/verification", config.base_path);
    let form = match Form::<VerificationActionForm>::from_request(request, state).await {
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

fn finish_verification<T>(
    config: &AdminConfig,
    result: ApiResult<T>,
    log_label: &str,
    ok_msg: &str,
    err_msg: &str,
) -> Response {
    let data = if result.log_error(log_label).is_some() {
        FlashData::success(ok_msg)
    } else {
        FlashData::error(err_msg)
    };
    flash::redirect_with_flash(
        &format!("{}/verification", config.base_path),
        data,
        config.secure_cookies(),
    )
}
