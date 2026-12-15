%% SPDX-License-Identifier: AGPL-3.0-or-later

-module(presence_payload).
-typing([eqwalizer]).

-export([build/5, build/6]).

-export_type([status/0, custom_status/0]).

-type status() :: online | offline | idle | dnd | invisible | binary().
-type custom_status() :: map() | null.

-spec build(map(), status(), boolean(), boolean(), custom_status()) -> map().
build(UserData, Status, Mobile, Afk, CustomStatus) ->
    build(UserData, Status, Mobile, Afk, CustomStatus, []).

-spec build(
    map(), status(), boolean(), boolean(), custom_status(), [presence_activity:activity()]
) -> map().
build(UserData, Status, Mobile, Afk, CustomStatus, Activities) ->
    StatusBin = ensure_status_binary(Status),
    #{
        <<"user">> => user_utils:normalize_user(UserData),
        <<"status">> => StatusBin,
        <<"mobile">> => Mobile,
        <<"afk">> => Afk,
        <<"custom_status">> => custom_status_for(
            StatusBin, visible_custom_status(UserData, CustomStatus)
        ),
        <<"activities">> => activities_for(
            StatusBin, visible_activities(UserData, Activities)
        )
    }.

-spec visible_activities(map(), term()) -> term().
visible_activities(UserData, Activities) ->
    case user_utils:profile_restricted(UserData) of
        true -> [];
        false -> Activities
    end.

-spec activities_for(binary(), term()) -> [presence_activity:activity()].
activities_for(<<"offline">>, _Activities) ->
    [];
activities_for(<<"invisible">>, _Activities) ->
    [];
activities_for(_StatusBin, Activities) when is_list(Activities) ->
    [Activity || Activity <- Activities, is_map(Activity)];
activities_for(_StatusBin, _Activities) ->
    [].

-spec visible_custom_status(map(), term()) -> term().
visible_custom_status(UserData, CustomStatus) ->
    case user_utils:profile_restricted(UserData) of
        true -> null;
        false -> CustomStatus
    end.

-spec ensure_status_binary(term()) -> binary().
ensure_status_binary(online) -> <<"online">>;
ensure_status_binary(offline) -> <<"offline">>;
ensure_status_binary(idle) -> <<"idle">>;
ensure_status_binary(dnd) -> <<"dnd">>;
ensure_status_binary(invisible) -> <<"offline">>;
ensure_status_binary(<<"invisible">>) -> <<"offline">>;
ensure_status_binary(Status) when is_binary(Status) -> Status;
ensure_status_binary(_) -> <<"offline">>.

-spec custom_status_for(binary(), term()) -> custom_status().
custom_status_for(<<"offline">>, _CustomStatus) ->
    null;
custom_status_for(<<"invisible">>, _CustomStatus) ->
    null;
custom_status_for(_StatusBin, CustomStatus) ->
    custom_status_expiry:clear_if_expired(normalize_custom_status(CustomStatus)).

-spec normalize_custom_status(term()) -> custom_status().
normalize_custom_status(null) -> null;
normalize_custom_status(CustomStatus) when is_map(CustomStatus) -> CustomStatus;
normalize_custom_status(_) -> null.
