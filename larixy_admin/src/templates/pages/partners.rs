// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::{
    acl,
    api::types::{PartnerApplication, PartnerMetricsSnapshot},
    config::AdminConfig,
    middleware::auth::AuthContext,
    templates::{
        components::{
            error_display::error_alert,
            form::csrf_input,
            media::{guild_icon_url, initials},
            page_container::page_header,
            table::empty_state,
        },
        layout::admin_layout,
    },
    utils::bigint::format_discriminator,
    utils::timestamps::format_admin_timestamp,
    utils::user_tag::display_with_tag,
};
use maud::{Markup, html};

fn tabs_bar(base: &str, tab: &str, pending_count: usize, partners_count: usize) -> Markup {
    let base_class = "px-4 py-2 rounded-md text-sm font-medium transition-colors";
    let active = "bg-neutral-800 text-white";
    let inactive = "bg-neutral-100 text-neutral-600 hover:bg-neutral-200";
    html! {
        div class="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm mb-6" {
            div class="flex gap-2" {
                a href={(base) "/partners?tab=pending"}
                    class={(base_class) " " (if tab == "pending" { active } else { inactive })} {
                    "Solicitudes pendientes"
                    @if tab == "pending" {
                        " (" (pending_count) ")"
                    }
                }
                a href={(base) "/partners?tab=partners"}
                    class={(base_class) " " (if tab == "partners" { active } else { inactive })} {
                    "Servidores Partner"
                    @if tab == "partners" {
                        " (" (partners_count) ")"
                    }
                }
            }
        }
    }
}

fn community_type_label(community_type: i32) -> &'static str {
    match community_type {
        0 => "Creador de contenido",
        1 => "Comunidad de gaming",
        2 => "Proyecto de código abierto",
        3 => "Estudio de videojuegos",
        4 => "Comunidad temática",
        5 => "Otro",
        _ => "Desconocido",
    }
}

fn owner_display(
    owner_id: &str,
    username: Option<&str>,
    global_name: Option<&str>,
    discriminator: Option<&str>,
) -> String {
    let Some(username) = username else {
        return owner_id.to_owned();
    };
    let Some(discriminator) = discriminator else {
        return owner_id.to_owned();
    };
    display_with_tag(
        global_name,
        username,
        &format_discriminator(discriminator),
        false,
    )
}

fn metrics_line(snapshot: &PartnerMetricsSnapshot) -> String {
    let retention = match snapshot.retention_percent {
        Some(value) => format!("{value:.0}%"),
        None => "sin datos".to_owned(),
    };
    let joined_last_week = snapshot.weekly_joins.first().copied().unwrap_or(0);
    format!(
        "Miembros al postular: {} · Antigüedad: {} días · Retención semana 1: {} · Altas la última semana: {}",
        snapshot.member_count, snapshot.guild_age_days, retention, joined_last_week
    )
}

fn application_card(
    config: &AdminConfig,
    base: &str,
    app: &PartnerApplication,
    actions: Markup,
) -> Markup {
    let name = app.guild_name.as_str();
    let icon_url = guild_icon_url(config, &app.guild_id, app.guild_icon.as_deref(), 160, true);
    let owner = owner_display(
        &app.guild_owner_id,
        app.guild_owner_username.as_deref(),
        app.guild_owner_global_name.as_deref(),
        app.guild_owner_discriminator.as_deref(),
    );
    html! {
        div class="rounded-lg bg-white border border-neutral-200 p-6" {
            div class="flex flex-col gap-4" {
                div class="flex items-start gap-4" {
                    @if let Some(url) = icon_url {
                        img src=(url) alt=(name) class="h-16 w-16 flex-shrink-0 rounded-full bg-neutral-200";
                    } @else {
                        div class="flex h-16 w-16 flex-shrink-0 items-center justify-center \
                                   rounded-full bg-neutral-200 font-medium text-base text-neutral-600" {
                            (initials(name))
                        }
                    }
                    div class="min-w-0 flex-1" {
                        h2 class="text-lg font-semibold text-neutral-900" { (name) }
                        p class="text-sm text-neutral-500 break-all" {
                            "ID: "
                            a href={(base) "/guilds/" (app.guild_id)}
                                class="hover:text-blue-600 hover:underline" {
                                (app.guild_id)
                            }
                        }
                        p class="text-sm text-neutral-500" {
                            "Miembros: " (app.guild_member_count)
                        }
                        p class="text-sm text-neutral-500" {
                            "Propietario: "
                            a href={(base) "/users/" (app.guild_owner_id)}
                                class="hover:text-blue-600 hover:underline" {
                                (owner)
                            }
                        }
                    }
                }
                div class="grid grid-cols-1 gap-4 sm:grid-cols-2" {
                    div {
                        p class="text-xs text-neutral-500 mb-1 uppercase" { "Tipo de comunidad" }
                        p class="text-sm" { (community_type_label(app.community_type)) }
                    }
                    div {
                        p class="text-xs text-neutral-500 mb-1 uppercase" { "Sitio web" }
                        @if let Some(website) = &app.website {
                            p class="text-sm break-all" {
                                a href=(website) class="text-blue-600 hover:underline" { (website) }
                            }
                        } @else {
                            p class="text-sm" { "—" }
                        }
                    }
                    div class="sm:col-span-2" {
                        p class="text-xs text-neutral-500 mb-1 uppercase" { "Sobre la comunidad" }
                        p class="whitespace-pre-wrap break-words text-neutral-900 text-sm" {
                            (app.about)
                        }
                    }
                    div class="sm:col-span-2" {
                        p class="text-xs text-neutral-500 mb-1 uppercase" { "Por qué quiere ser Partner" }
                        p class="whitespace-pre-wrap break-words text-neutral-900 text-sm" {
                            (app.why_partner)
                        }
                    }
                    div class="sm:col-span-2" {
                        p class="text-xs text-neutral-500 mb-1 uppercase" { "Enlaces" }
                        @if app.social_links.is_empty() {
                            p class="text-sm text-neutral-500" { "Sin enlaces" }
                        } @else {
                            div class="flex flex-col gap-1" {
                                @for link in &app.social_links {
                                    p class="text-sm break-all" {
                                        (link.platform) ": "
                                        a href=(link.url) class="text-blue-600 hover:underline" { (link.url) }
                                    }
                                }
                            }
                        }
                    }
                    @if let Some(snapshot) = &app.metrics_snapshot {
                        div class="sm:col-span-2" {
                            p class="text-xs text-neutral-500 mb-1 uppercase" { "Métricas" }
                            p class="text-sm" { (metrics_line(snapshot)) }
                        }
                    }
                    div {
                        p class="text-xs text-neutral-500 mb-1 uppercase" { "Postulación" }
                        p class="text-sm" { (format_admin_timestamp(&app.applied_at)) }
                    }
                    @if let Some(reviewed_at) = &app.reviewed_at {
                        div {
                            p class="text-xs text-neutral-500 mb-1 uppercase" { "Revisión" }
                            p class="text-sm" { (format_admin_timestamp(reviewed_at)) }
                        }
                    }
                }
                (actions)
            }
        }
    }
}

fn pending_card(
    config: &AdminConfig,
    base: &str,
    csrf_token: &str,
    app: &PartnerApplication,
    can_review: bool,
) -> Markup {
    application_card(
        config,
        base,
        app,
        html! {
            @if can_review {
                div class="flex flex-col gap-3 border-neutral-200 border-t pt-4 \
                           sm:flex-row sm:items-start" {
                    form method="post" action={(base) "/partners/approve"}
                        class="flex-shrink-0" {
                        (csrf_input(csrf_token))
                        input type="hidden" name="guild_id" value=(&app.guild_id);
                        button type="submit"
                            class="inline-flex items-center justify-center gap-2 font-medium \
                                   rounded-lg bg-neutral-900 text-white px-3 py-1.5 text-sm" {
                            "Aprobar"
                        }
                    }
                    form method="post" action={(base) "/partners/reject"}
                        class="flex flex-1 flex-col gap-2 sm:flex-row" {
                        (csrf_input(csrf_token))
                        input type="hidden" name="guild_id" value=(&app.guild_id);
                        input type="text" name="reason" required minlength="1" maxlength="500"
                            placeholder="Motivo del rechazo (obligatorio)"
                            class="flex-1 rounded-md border border-neutral-300 px-3 py-1.5 \
                                   text-sm focus:border-neutral-500 focus:outline-none";
                        button type="submit"
                            class="inline-flex items-center justify-center gap-2 font-medium \
                                   rounded-lg bg-red-600 text-white px-3 py-1.5 text-sm" {
                            "Rechazar"
                        }
                    }
                }
            }
        },
    )
}

pub fn partners_page(
    config: &AdminConfig,
    auth: &AuthContext,
    tab: &str,
    csrf_token: &str,
    pending: Option<&[PartnerApplication]>,
    partners: Option<&[PartnerApplication]>,
    load_error: Option<&str>,
) -> Markup {
    let base = &config.base_path;
    let admin_acls = auth.acls();
    let can_review = acl::has_permission(admin_acls, acl::DISCOVERY_REVIEW);
    let pending_count = pending.map(|p| p.len()).unwrap_or(0);
    let partners_count = partners.map(|p| p.len()).unwrap_or(0);
    let content = html! {
        (page_header(
            "Partner",
            Some("Revisa las solicitudes del programa Partner y los servidores que ya lo tienen."),
        ))

        (tabs_bar(base, tab, pending_count, partners_count))

        @if let Some(error) = load_error {
            (error_alert(error))
        }

        @if !can_review {
            div class="rounded-lg border border-neutral-200 bg-white p-6 text-sm text-neutral-500" {
                "No tienes permiso para revisar solicitudes Partner."
            }
        } @else if load_error.is_some() {
        } @else if tab == "pending" {
            @if let Some(apps) = pending {
                @if apps.is_empty() {
                    (empty_state("No hay solicitudes pendientes. Todo al día."))
                } @else {
                    div class="flex flex-col gap-4" {
                        @for app in apps {
                            (pending_card(config, base, csrf_token, app, can_review))
                        }
                    }
                }
            } @else {
                (empty_state("No hay solicitudes pendientes. Todo al día."))
            }
        } @else {
            @if let Some(apps) = partners {
                @if apps.is_empty() {
                    (empty_state("Todavía no hay servidores Partner."))
                } @else {
                    div class="flex flex-col gap-4" {
                        @for app in apps {
                            (application_card(config, base, app, html! {}))
                        }
                    }
                }
            } @else {
                (empty_state("Todavía no hay servidores Partner."))
            }
        }
    };
    admin_layout(config, auth, "Partner", "partners", None, content)
}
