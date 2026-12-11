// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    api::client::AdminApiClient,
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
    extract::{FromRequest, Path, Request, State},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
};
use serde::Deserialize;

#[derive(Deserialize)]
struct CreatorCodeForm {
    #[serde(default)]
    _csrf: Option<String>,
    #[serde(default)]
    code: Option<String>,
    #[serde(default)]
    owner_user_id: Option<String>,
    #[serde(default)]
    commission_percent: Option<String>,
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/creator-codes", get(creator_codes_page).post(creator_codes_create))
        .route(
            "/creator-codes/{code}/deactivate",
            post(creator_codes_deactivate),
        )
        .route(
            "/creator-codes/{code}/mark-paid",
            post(creator_codes_mark_paid),
        )
}

fn list_url(config: &AdminConfig) -> String {
    format!("{}/creator-codes", config.base_path)
}

async fn creator_codes_page(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    csrf: axum::Extension<CsrfToken>,
) -> Response {
    let config = state.config();
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    let (codes, load_error) = match client.list_creator_codes().await {
        Ok(response) => (Some(response.codes), None),
        Err(error) => {
            tracing::warn!(%error, "admin API request failed: list creator codes");
            (
                None,
                Some("No se pudieron cargar los códigos de creador.".to_owned()),
            )
        }
    };
    let markup = templates::pages::creator_codes::creator_codes_page(
        config,
        &auth.0,
        &csrf.0.0,
        codes.as_deref(),
        load_error.as_deref(),
    );
    Html(markup.into_string()).into_response()
}

async fn creator_codes_create(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    request: Request,
) -> Response {
    let config = state.config();
    let target = list_url(config);
    let form: CreatorCodeForm = match Form::from_request(request, &state).await {
        Ok(Form(form)) => form,
        Err(error) => {
            tracing::warn!(%error, "failed to parse creator code form");
            return flash::redirect_error(config, &target, "Datos de formulario no válidos");
        }
    };
    let Some(code) = clean_string(form.code.as_deref().unwrap_or("")) else {
        return flash::redirect_error(config, &target, "Falta el código");
    };
    let Some(owner_user_id) = clean_string(form.owner_user_id.as_deref().unwrap_or("")) else {
        return flash::redirect_error(config, &target, "Falta el ID de usuario del dueño");
    };
    let commission_percent = match clean_string(form.commission_percent.as_deref().unwrap_or("")) {
        None => None,
        Some(raw) => match raw.replace(',', ".").parse::<f64>() {
            Ok(percent) if (0.0..=100.0).contains(&percent) => Some(percent),
            _ => {
                return flash::redirect_error(
                    config,
                    &target,
                    "La comisión debe ser un número entre 0 y 100",
                );
            }
        },
    };
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    match client
        .upsert_creator_code(&code, &owner_user_id, commission_percent)
        .await
    {
        Ok(()) => flash::redirect_with_flash(
            &target,
            FlashData::success(format!("Código de creador «{code}» guardado")),
            config.secure_cookies(),
        ),
        Err(error) => {
            tracing::warn!(%error, "admin API request failed: upsert creator code");
            flash::redirect_error(
                config,
                &target,
                error.refusal_message("No se pudo guardar el código de creador"),
            )
        }
    }
}

async fn creator_codes_deactivate(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Path(code): Path<String>,
) -> Response {
    let config = state.config();
    let target = list_url(config);
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    match client.deactivate_creator_code(&code).await {
        Ok(()) => flash::redirect_with_flash(
            &target,
            FlashData::success(format!("Código de creador «{code}» desactivado")),
            config.secure_cookies(),
        ),
        Err(error) => {
            tracing::warn!(%error, "admin API request failed: deactivate creator code");
            flash::redirect_error(
                config,
                &target,
                error.refusal_message("No se pudo desactivar el código de creador"),
            )
        }
    }
}

async fn creator_codes_mark_paid(
    State(state): State<AppState>,
    auth: axum::Extension<AuthContext>,
    Path(code): Path<String>,
) -> Response {
    let config = state.config();
    let target = list_url(config);
    let client = AdminApiClient::new(state.http_client(), config, &auth.0.session);
    match client.mark_creator_code_paid(&code).await {
        Ok(response) => {
            let message = match &response.marked_paid {
                Some(serde_json::Value::Number(count)) => {
                    format!("«{code}»: {count} pago(s) marcados como pagados")
                }
                _ => format!("«{code}»: pendiente marcado como pagado"),
            };
            flash::redirect_with_flash(
                &target,
                FlashData::success(message),
                config.secure_cookies(),
            )
        }
        Err(error) => {
            tracing::warn!(%error, "admin API request failed: mark creator code paid");
            flash::redirect_error(
                config,
                &target,
                error.refusal_message("No se pudo marcar como pagado"),
            )
        }
    }
}
