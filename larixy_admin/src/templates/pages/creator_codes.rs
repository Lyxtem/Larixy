// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    api::types::CreatorCode,
    config::AdminConfig,
    middleware::auth::AuthContext,
    templates::{
        components::{
            badge::{BadgeVariant, badge},
            error_display::error_alert,
            form::{
                FORM_INPUT_CLASS, csrf_input, danger_button_for, form_actions, form_field_group,
                secondary_button_for, submit_button,
            },
            page_container::{card, page_header},
            table::{data_table, empty_state, table_cell, table_row},
        },
        layout::admin_layout,
    },
};
use maud::{Markup, html};

fn format_usd(cents: i64) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let absolute = cents.unsigned_abs();
    format!("{sign}US${}.{:02}", absolute / 100, absolute % 100)
}

fn format_percent(percent: f64) -> String {
    if percent.fract() == 0.0 {
        format!("{}%", percent as i64)
    } else {
        format!("{percent}%")
    }
}

fn code_row(base: &str, csrf_token: &str, code: &CreatorCode) -> Markup {
    let deactivate_action = format!("{base}/creator-codes/{}/deactivate", code.code);
    let mark_paid_action = format!("{base}/creator-codes/{}/mark-paid", code.code);
    let deactivate_confirm = format!(
        "return confirm('¿Desactivar el código «{}»? Dejará de atribuir compras nuevas.')",
        code.code
    );
    let mark_paid_confirm = format!(
        "return confirm('¿Marcar como pagado el pendiente de «{}» ({})? Hazlo solo después de pagarle al creador por fuera.')",
        code.code,
        format_usd(code.pending_cents)
    );
    table_row(html! {
        (table_cell(false, html! {
            span class="font-semibold" { (code.code) }
            @if code.payout_eligible {
                div class="mt-1" { (badge("Listo para pagar", BadgeVariant::Success)) }
            }
        }))
        (table_cell(true, html! {
            a href={(base) "/users/" (code.owner_user_id)}
                class="hover:text-blue-600 hover:underline break-all" {
                (code.owner_user_id)
            }
        }))
        (table_cell(true, html! { (format_percent(code.commission_percent)) }))
        (table_cell(true, html! {
            @if code.active {
                (badge("Activo", BadgeVariant::Success))
            } @else {
                (badge("Inactivo", BadgeVariant::Default))
            }
        }))
        (table_cell(true, html! { (code.attributed_purchases) }))
        (table_cell(false, html! { (format_usd(code.available_cents)) }))
        (table_cell(true, html! {
            (format_usd(code.processing_cents))
            @if let Some(next_available_at) = &code.next_available_at {
                @if code.processing_cents > 0 {
                    div class="mt-1 text-xs text-neutral-500" {
                        "desde " (next_available_at.get(..10).unwrap_or(next_available_at))
                    }
                }
            }
        }))
        (table_cell(true, html! { (format_usd(code.pending_cents)) }))
        (table_cell(true, html! { (format_usd(code.paid_cents)) }))
        (table_cell(true, html! { (format_usd(code.total_cents)) }))
        (table_cell(true, html! {
            @match &code.paypal_email {
                Some(email) => { span class="break-all" { (email) } }
                None => { span class="text-neutral-400" { "Sin PayPal" } }
            }
        }))
        (table_cell(true, html! {
            div class="flex flex-wrap gap-2" {
                @if code.pending_cents > 0 {
                    form method="post" action=(mark_paid_action)
                        onsubmit=(mark_paid_confirm) {
                        (csrf_input(csrf_token))
                        (secondary_button_for("Marcar pagado", &code.code))
                    }
                }
                @if code.active {
                    form method="post" action=(deactivate_action)
                        onsubmit=(deactivate_confirm) {
                        (csrf_input(csrf_token))
                        (danger_button_for("Desactivar", &code.code))
                    }
                }
            }
        }))
    })
}

pub fn creator_codes_page(
    config: &AdminConfig,
    auth: &AuthContext,
    csrf_token: &str,
    codes: Option<&[CreatorCode]>,
    load_error: Option<&str>,
) -> Markup {
    let base = &config.base_path;
    let content = html! {
        (page_header(
            "Códigos de Creador",
            Some("Códigos del programa de creadores: comisión por compra atribuida y pago manual desde US$20 de pendiente."),
        ))

        @if let Some(error) = load_error {
            (error_alert(error))
        }

        (card(html! {
            div class="flex flex-col gap-4" {
                h2 class="text-xl font-semibold text-neutral-900" {
                    "Crear o actualizar código"
                }
                p class="text-sm text-neutral-500" {
                    "Si el código ya existe, se actualizan su dueño y su comisión. "
                    "El comprador recibe 10% de descuento en cada compra con el código y no puede usar su propio código."
                }
                form method="post" action={(base) "/creator-codes"} {
                    (csrf_input(csrf_token))
                    div class="flex flex-col gap-4" {
                        div class="grid grid-cols-1 gap-4 sm:grid-cols-3" {
                            (form_field_group(
                                "Código", "creator-code", true, None,
                                Some("Se guarda en mayúsculas. Enlace: larixy.xyz/?creador=CODIGO"),
                                html! {
                                    input type="text" id="creator-code" name="code"
                                        required minlength="3" maxlength="32"
                                        placeholder="EJEMPLO"
                                        class=(FORM_INPUT_CLASS);
                                },
                            ))
                            (form_field_group(
                                "ID de usuario del creador", "creator-owner-user-id",
                                true, None, None,
                                html! {
                                    input type="text" id="creator-owner-user-id"
                                        name="owner_user_id" required
                                        inputmode="numeric" pattern="[0-9]+"
                                        class=(FORM_INPUT_CLASS);
                                },
                            ))
                            (form_field_group(
                                "Comisión %", "creator-commission-percent",
                                false, None,
                                Some("Porcentaje de lo pagado que gana el creador."),
                                html! {
                                    input type="number" id="creator-commission-percent"
                                        name="commission_percent" value="40"
                                        min="1" max="100" step="1" required
                                        class=(FORM_INPUT_CLASS);
                                },
                            ))
                        }
                        (form_actions(html! {
                            (submit_button("Guardar código"))
                        }))
                    }
                }
            }
        }))

        @match codes {
            Some([]) => {
                (empty_state("Todavía no hay códigos de creador. Crea el primero con el formulario de arriba."))
            }
            Some(codes) => {
                (data_table(
                    &[
                        "Código", "Dueño", "Comisión", "Estado", "Ventas",
                        "Disponible", "En proceso", "Pendiente", "Pagado", "Total", "PayPal", "Acciones",
                    ],
                    html! {
                        @for code in codes {
                            (code_row(base, csrf_token, code))
                        }
                    },
                ))
            }
            None => {}
        }
    };
    admin_layout(config, auth, "Códigos de Creador", "creator-codes", None, content)
}
