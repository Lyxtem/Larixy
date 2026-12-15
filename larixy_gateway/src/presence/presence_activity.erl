%% SPDX-License-Identifier: AGPL-3.0-or-later

-module(presence_activity).
-typing([eqwalizer]).

-export([
    enabled/0,
    process_update/2,
    process_update/3,
    validate/1,
    validate/2,
    visible_activity/1,
    error_payload/1,
    error_payload/2
]).

-export_type([activity/0, error_code/0]).

-type activity() :: #{binary() => term()}.
-type error_code() :: invalid_activity | not_allowed | rate_limited.
-type field_result() :: {ok, term() | absent} | error.

-define(MAX_NAME_LENGTH, 64).
-define(MAX_TEXT_LENGTH, 128).
-define(TIMESTAMP_WINDOW_MS, 31536000000).
-define(START_FUTURE_TOLERANCE_MS, 300000).

%% Whether this instance accepts Rich Presence activities from bots.
%% Controlled by LARIXY_GATEWAY_RICH_PRESENCE_ENABLED, on by default.
-spec enabled() -> boolean().
enabled() ->
    case larixy_gateway_env:get(rich_presence_enabled) of
        false -> false;
        _ -> true
    end.

%% Applies the Rich Presence rules to one presence update. Omitting
%% activities leaves the session activity untouched, [] and null clear it,
%% and publishing requires a bot session on an instance that allows it.
%% A rejected activities field is removed from the update so the rest of
%% the presence change still applies, and the caller dispatches the
%% returned PRESENCE_ERROR payload to the session.
-spec process_update(map(), boolean()) -> {map(), map() | none}.
process_update(Update, IsBot) ->
    process_update(Update, IsBot, enabled()).

-spec process_update(map(), boolean(), boolean()) -> {map(), map() | none}.
process_update(Update, IsBot, Enabled) ->
    case maps:find(<<"activities">>, Update) of
        error -> {Update, none};
        {ok, null} -> {Update#{<<"activities">> => []}, none};
        {ok, []} -> {Update, none};
        {ok, Raw} -> process_publish(Update, Raw, IsBot, Enabled)
    end.

-spec process_publish(map(), term(), boolean(), boolean()) -> {map(), map() | none}.
process_publish(Update, Raw, true, true) ->
    case validate(Raw) of
        {ok, Activities} -> {Update#{<<"activities">> => Activities}, none};
        {error, invalid_activity} -> reject(Update, invalid_activity)
    end;
process_publish(Update, _Raw, _IsBot, _Enabled) ->
    reject(Update, not_allowed).

-spec reject(map(), error_code()) -> {map(), map()}.
reject(Update, Code) ->
    {maps:remove(<<"activities">>, Update), error_payload(Code)}.

-spec validate(term()) -> {ok, [activity()]} | {error, invalid_activity}.
validate(Raw) ->
    validate(Raw, erlang:system_time(millisecond)).

-spec validate(term(), integer()) -> {ok, [activity()]} | {error, invalid_activity}.
validate(null, _NowMs) ->
    {ok, []};
validate([], _NowMs) ->
    {ok, []};
validate([Activity], NowMs) when is_map(Activity) ->
    case validate_activity(Activity, NowMs) of
        {ok, Normalized} -> {ok, [Normalized]};
        error -> {error, invalid_activity}
    end;
validate(_Raw, _NowMs) ->
    {error, invalid_activity}.

%% Unknown fields are ignored and never stored or broadcast, so a bot
%% prepared for a later Rich Presence version still publishes its text
%% activity here.
-spec validate_activity(map(), integer()) -> {ok, activity()} | error.
validate_activity(Activity, NowMs) ->
    Fields = [
        {<<"type">>, activity_type(Activity)},
        {<<"name">>, text_field(Activity, <<"name">>, ?MAX_NAME_LENGTH, true)},
        {<<"details">>, text_field(Activity, <<"details">>, ?MAX_TEXT_LENGTH, false)},
        {<<"state">>, text_field(Activity, <<"state">>, ?MAX_TEXT_LENGTH, false)},
        {<<"timestamps">>, timestamps_field(Activity, NowMs)}
    ],
    build_activity(Fields, #{}).

-spec build_activity([{binary(), field_result()}], activity()) -> {ok, activity()} | error.
build_activity([], Acc) ->
    {ok, Acc};
build_activity([{_Key, error} | _Rest], _Acc) ->
    error;
build_activity([{_Key, {ok, absent}} | Rest], Acc) ->
    build_activity(Rest, Acc);
build_activity([{Key, {ok, Value}} | Rest], Acc) ->
    build_activity(Rest, Acc#{Key => Value}).

-spec activity_type(map()) -> field_result().
activity_type(Activity) ->
    case maps:find(<<"type">>, Activity) of
        {ok, Type} when Type =:= 0; Type =:= 2; Type =:= 3; Type =:= 5 ->
            {ok, Type};
        _ ->
            error
    end.

-spec text_field(map(), binary(), pos_integer(), boolean()) -> field_result().
text_field(Activity, Key, MaxLength, Required) ->
    case maps:find(Key, Activity) of
        error -> missing_text(Required);
        {ok, null} -> missing_text(Required);
        {ok, Value} when is_binary(Value) -> validate_text(Value, MaxLength, Required);
        {ok, _Value} -> error
    end.

-spec missing_text(boolean()) -> field_result().
missing_text(true) -> error;
missing_text(false) -> {ok, absent}.

-spec validate_text(binary(), pos_integer(), boolean()) -> field_result().
validate_text(Value, MaxLength, Required) ->
    case unicode:characters_to_list(Value) of
        Codepoints when is_list(Codepoints) ->
            validate_text_codepoints(Value, Codepoints, MaxLength, Required);
        _ ->
            error
    end.

-spec validate_text_codepoints(binary(), [integer()], pos_integer(), boolean()) ->
    field_result().
validate_text_codepoints(Value, Codepoints, MaxLength, Required) ->
    case lists:any(fun is_control_codepoint/1, Codepoints) of
        true -> error;
        false -> validate_trimmed_text(string:trim(Value), MaxLength, Required)
    end.

-spec is_control_codepoint(integer()) -> boolean().
is_control_codepoint(Codepoint) ->
    Codepoint < 16#20 orelse (Codepoint >= 16#7F andalso Codepoint =< 16#9F).

-spec validate_trimmed_text(binary(), pos_integer(), boolean()) -> field_result().
validate_trimmed_text(Trimmed, MaxLength, Required) ->
    Length = string:length(Trimmed),
    validate_text_length(Trimmed, Length, MaxLength, Required).

-spec validate_text_length(binary(), non_neg_integer(), pos_integer(), boolean()) ->
    field_result().
validate_text_length(_Trimmed, 0, _MaxLength, true) ->
    error;
validate_text_length(_Trimmed, 0, _MaxLength, false) ->
    {ok, absent};
validate_text_length(Trimmed, Length, MaxLength, _Required) when Length =< MaxLength ->
    {ok, Trimmed};
validate_text_length(_Trimmed, _Length, _MaxLength, _Required) ->
    error.

-spec timestamps_field(map(), integer()) -> field_result().
timestamps_field(Activity, NowMs) ->
    case maps:find(<<"timestamps">>, Activity) of
        error -> {ok, absent};
        {ok, null} -> {ok, absent};
        {ok, Timestamps} when is_map(Timestamps) -> validate_timestamps(Timestamps, NowMs);
        {ok, _Value} -> error
    end.

-spec validate_timestamps(map(), integer()) -> field_result().
validate_timestamps(Timestamps, NowMs) ->
    Start = timestamp_value(Timestamps, <<"start">>),
    End = timestamp_value(Timestamps, <<"end">>),
    case timestamps_in_window(Start, End, NowMs) of
        true -> build_timestamps(Start, End);
        false -> error
    end.

-spec timestamp_value(map(), binary()) -> {ok, integer()} | absent | error.
timestamp_value(Timestamps, Key) ->
    case maps:find(Key, Timestamps) of
        error -> absent;
        {ok, null} -> absent;
        {ok, Value} when is_integer(Value) -> {ok, Value};
        {ok, _Value} -> error
    end.

-spec timestamps_in_window(
    {ok, integer()} | absent | error, {ok, integer()} | absent | error, integer()
) -> boolean().
timestamps_in_window(error, _End, _NowMs) ->
    false;
timestamps_in_window(_Start, error, _NowMs) ->
    false;
timestamps_in_window(Start, End, NowMs) ->
    start_in_window(Start, NowMs) andalso
        end_in_window(End, NowMs) andalso
        end_after_start(Start, End).

-spec start_in_window({ok, integer()} | absent, integer()) -> boolean().
start_in_window(absent, _NowMs) ->
    true;
start_in_window({ok, Start}, NowMs) ->
    Start >= NowMs - ?TIMESTAMP_WINDOW_MS andalso
        Start =< NowMs + ?START_FUTURE_TOLERANCE_MS.

%% An end that already passed is accepted; only the future side and the
%% ordering against start are bounded.
-spec end_in_window({ok, integer()} | absent, integer()) -> boolean().
end_in_window(absent, _NowMs) ->
    true;
end_in_window({ok, End}, NowMs) ->
    End >= 0 andalso End =< NowMs + ?TIMESTAMP_WINDOW_MS.

-spec end_after_start({ok, integer()} | absent, {ok, integer()} | absent) -> boolean().
end_after_start({ok, Start}, {ok, End}) ->
    End > Start;
end_after_start(_Start, _End) ->
    true.

-spec build_timestamps({ok, integer()} | absent, {ok, integer()} | absent) -> field_result().
build_timestamps(absent, absent) ->
    {ok, absent};
build_timestamps(Start, End) ->
    Timestamps = add_timestamp(<<"end">>, End, add_timestamp(<<"start">>, Start, #{})),
    {ok, Timestamps}.

-spec add_timestamp(binary(), {ok, integer()} | absent, map()) -> map().
add_timestamp(_Key, absent, Timestamps) ->
    Timestamps;
add_timestamp(Key, {ok, Value}, Timestamps) ->
    Timestamps#{Key => Value}.

%% The visible activity is the most recently published one among the
%% sessions that are not offline or invisible. Clearing or disconnecting
%% the winning session promotes the next most recent activity.
-spec visible_activity(#{binary() => map()}) -> [activity()].
visible_activity(Sessions) ->
    Candidates = [
        {maps:get(activity_seq, Session, 0), maps:get(activity, Session)}
     || Session <- maps:values(Sessions), session_activity_visible(Session)
    ],
    pick_visible_activity(Candidates).

-spec session_activity_visible(map()) -> boolean().
session_activity_visible(Session) ->
    Status = maps:get(status, Session, offline),
    Visible = Status =:= online orelse Status =:= idle orelse Status =:= dnd,
    Visible andalso is_map(maps:get(activity, Session, undefined)).

-spec pick_visible_activity([{integer(), activity()}]) -> [activity()].
pick_visible_activity([]) ->
    [];
pick_visible_activity([First | Rest]) ->
    {_Seq, Activity} = lists:foldl(fun newer_activity/2, First, Rest),
    [Activity].

-spec newer_activity({integer(), activity()}, {integer(), activity()}) ->
    {integer(), activity()}.
newer_activity({Seq, _Activity} = Candidate, {BestSeq, _Best} = Best) ->
    case Seq > BestSeq of
        true -> Candidate;
        false -> Best
    end.

-spec error_payload(error_code()) -> map().
error_payload(Code) ->
    #{
        <<"code">> => atom_to_binary(Code, utf8),
        <<"message">> => error_message(Code),
        <<"applied">> => Code =/= rate_limited
    }.

-spec error_payload(rate_limited, non_neg_integer()) -> map().
error_payload(rate_limited, RetryAfterMs) ->
    (error_payload(rate_limited))#{<<"retry_after">> => RetryAfterMs / 1000}.

-spec error_message(error_code()) -> binary().
error_message(invalid_activity) ->
    <<"The activities field was rejected and the rest of the presence update was applied.">>;
error_message(not_allowed) ->
    <<"This session cannot publish activities; the rest of the presence update was applied.">>;
error_message(rate_limited) ->
    <<"Presence updates are rate limited; nothing from this update was applied.">>.
