%% SPDX-License-Identifier: AGPL-3.0-or-later

-module(presence_activity_tests).

-include_lib("eunit/include/eunit.hrl").

-define(NOW, 1797206400000).
-define(DAY_MS, 86400000).
-define(YEAR_MS, 31536000000).

activity() ->
    #{
        <<"type">> => 0,
        <<"name">> => <<"Valorant">>,
        <<"details">> => <<"En partida competitiva">>,
        <<"state">> => <<"En grupo de 3">>,
        <<"timestamps">> => #{<<"start">> => ?NOW - 60000, <<"end">> => null}
    }.

validate(Activity) ->
    presence_activity:validate([Activity], ?NOW).

valid_activity_test() ->
    {ok, [Normalized]} = validate(activity()),
    ?assertEqual(0, maps:get(<<"type">>, Normalized)),
    ?assertEqual(<<"Valorant">>, maps:get(<<"name">>, Normalized)),
    ?assertEqual(#{<<"start">> => ?NOW - 60000}, maps:get(<<"timestamps">>, Normalized)).

unknown_fields_are_ignored_test() ->
    Activity = (activity())#{
        <<"application_id">> => <<"123">>,
        <<"assets">> => #{<<"large_image">> => <<"logo">>},
        <<"buttons">> => [#{<<"label">> => <<"Ver">>, <<"url">> => <<"https://example.com">>}]
    },
    {ok, [Normalized]} = validate(Activity),
    ?assertEqual(false, maps:is_key(<<"application_id">>, Normalized)),
    ?assertEqual(false, maps:is_key(<<"assets">>, Normalized)),
    ?assertEqual(false, maps:is_key(<<"buttons">>, Normalized)).

activity_types_test() ->
    [
        ?assertMatch({ok, [_]}, validate((activity())#{<<"type">> => Type}))
     || Type <- [0, 2, 3, 5]
    ],
    [
        ?assertEqual({error, invalid_activity}, validate((activity())#{<<"type">> => Type}))
     || Type <- [1, 4, 6, -1, <<"0">>, 0.0, null]
    ],
    ?assertEqual(
        {error, invalid_activity}, validate(maps:remove(<<"type">>, activity()))
    ).

activity_count_test() ->
    ?assertEqual({ok, []}, presence_activity:validate([], ?NOW)),
    ?assertEqual({ok, []}, presence_activity:validate(null, ?NOW)),
    ?assertEqual(
        {error, invalid_activity},
        presence_activity:validate([activity(), activity()], ?NOW)
    ),
    ?assertEqual({error, invalid_activity}, presence_activity:validate(activity(), ?NOW)),
    ?assertEqual({error, invalid_activity}, presence_activity:validate([<<"x">>], ?NOW)),
    ?assertEqual({error, invalid_activity}, presence_activity:validate(<<"x">>, ?NOW)).

name_limits_test() ->
    Name64 = binary:copy(<<"a">>, 64),
    Name65 = binary:copy(<<"a">>, 65),
    ?assertMatch({ok, [_]}, validate((activity())#{<<"name">> => Name64})),
    ?assertEqual({error, invalid_activity}, validate((activity())#{<<"name">> => Name65})),
    ?assertEqual({error, invalid_activity}, validate((activity())#{<<"name">> => <<>>})),
    ?assertEqual({error, invalid_activity}, validate((activity())#{<<"name">> => <<"   ">>})),
    ?assertEqual({error, invalid_activity}, validate(maps:remove(<<"name">>, activity()))),
    {ok, [Trimmed]} = validate((activity())#{<<"name">> => <<"  Valorant  ">>}),
    ?assertEqual(<<"Valorant">>, maps:get(<<"name">>, Trimmed)).

details_and_state_limits_test() ->
    Text128 = binary:copy(<<"b">>, 128),
    Text129 = binary:copy(<<"b">>, 129),
    ?assertMatch({ok, [_]}, validate((activity())#{<<"details">> => Text128})),
    ?assertEqual(
        {error, invalid_activity}, validate((activity())#{<<"details">> => Text129})
    ),
    ?assertEqual(
        {error, invalid_activity}, validate((activity())#{<<"state">> => Text129})
    ),
    ?assertEqual(
        {error, invalid_activity}, validate((activity())#{<<"details">> => 42})
    ),
    {ok, [NoDetails]} = validate((activity())#{<<"details">> => null}),
    ?assertEqual(false, maps:is_key(<<"details">>, NoDetails)).

control_characters_rejected_test() ->
    [
        ?assertEqual(
            {error, invalid_activity},
            validate((activity())#{<<"name">> => <<"Valo\nrant">>})
        ),
        ?assertEqual(
            {error, invalid_activity},
            validate((activity())#{<<"details">> => <<"linea\tcon tab">>})
        ),
        ?assertEqual(
            {error, invalid_activity},
            validate((activity())#{<<"state">> => <<"grupo", 16#7F, "x">>})
        )
    ].

unicode_length_counts_graphemes_test() ->
    Combining = unicode:characters_to_binary(lists:duplicate(64, [$e, 16#301])),
    TooLong = unicode:characters_to_binary(lists:duplicate(65, [$e, 16#301])),
    ?assertMatch({ok, [_]}, validate((activity())#{<<"name">> => Combining})),
    ?assertEqual({error, invalid_activity}, validate((activity())#{<<"name">> => TooLong})).

timestamp_window_test() ->
    Start = fun(Value) -> (activity())#{<<"timestamps">> => #{<<"start">> => Value}} end,
    ?assertMatch({ok, [_]}, validate(Start(?NOW - 10 * ?DAY_MS))),
    ?assertMatch({ok, [_]}, validate(Start(?NOW - ?YEAR_MS))),
    ?assertEqual({error, invalid_activity}, validate(Start(?NOW - ?YEAR_MS - 1))),
    ?assertMatch({ok, [_]}, validate(Start(?NOW + 4 * 60000))),
    ?assertMatch({ok, [_]}, validate(Start(?NOW + 5 * 60000))),
    ?assertEqual({error, invalid_activity}, validate(Start(?NOW + 5 * 60000 + 1))),
    ?assertEqual({error, invalid_activity}, validate(Start(1.5))).

end_timestamp_test() ->
    End = fun(Value) -> (activity())#{<<"timestamps">> => #{<<"end">> => Value}} end,
    ?assertMatch({ok, [_]}, validate(End(?NOW - ?DAY_MS))),
    ?assertMatch({ok, [_]}, validate(End(?NOW + ?YEAR_MS))),
    ?assertEqual({error, invalid_activity}, validate(End(?NOW + ?YEAR_MS + 1))),
    Both = (activity())#{
        <<"timestamps">> => #{<<"start">> => ?NOW, <<"end">> => ?NOW}
    },
    ?assertEqual({error, invalid_activity}, validate(Both)),
    ?assertEqual(
        {error, invalid_activity},
        validate((activity())#{<<"timestamps">> => <<"ayer">>})
    ).

process_update_omit_and_clear_test() ->
    Update = #{status => online, <<"custom_status">> => null},
    ?assertEqual({Update, none}, presence_activity:process_update(Update, true, true)),
    Cleared = Update#{<<"activities">> => []},
    ?assertEqual({Cleared, none}, presence_activity:process_update(Cleared, true, true)),
    NullClear = Update#{<<"activities">> => null},
    ?assertEqual(
        {Cleared, none}, presence_activity:process_update(NullClear, true, true)
    ),
    %% Clearing stays allowed for user sessions and with the switch off.
    ?assertEqual({Cleared, none}, presence_activity:process_update(Cleared, false, true)),
    ?assertEqual({Cleared, none}, presence_activity:process_update(Cleared, true, false)).

process_update_not_allowed_test() ->
    Update = #{status => idle, <<"activities">> => [activity()]},
    {Processed, Error} = presence_activity:process_update(Update, false, true),
    ?assertEqual(false, maps:is_key(<<"activities">>, Processed)),
    ?assertEqual(idle, maps:get(status, Processed)),
    ?assertEqual(<<"not_allowed">>, maps:get(<<"code">>, Error)),
    ?assertEqual(true, maps:get(<<"applied">>, Error)),
    {_Processed2, Error2} = presence_activity:process_update(Update, true, false),
    ?assertEqual(<<"not_allowed">>, maps:get(<<"code">>, Error2)).

process_update_invalid_activity_test() ->
    Invalid = (activity())#{<<"type">> => 1},
    Update = #{status => dnd, afk => true, <<"activities">> => [Invalid]},
    {Processed, Error} = presence_activity:process_update(Update, true, true),
    ?assertEqual(false, maps:is_key(<<"activities">>, Processed)),
    ?assertEqual(dnd, maps:get(status, Processed)),
    ?assertEqual(true, maps:get(afk, Processed)),
    ?assertEqual(<<"invalid_activity">>, maps:get(<<"code">>, Error)),
    ?assertEqual(true, maps:get(<<"applied">>, Error)).

process_update_valid_bot_test() ->
    Update = #{status => online, <<"activities">> => [activity()]},
    {Processed, none} = presence_activity:process_update(Update, true, true),
    [Normalized] = maps:get(<<"activities">>, Processed),
    ?assertEqual(<<"Valorant">>, maps:get(<<"name">>, Normalized)).

session_entry(Status, Activity, Seq) ->
    #{
        session_id => <<"s">>,
        status => Status,
        afk => false,
        mobile => false,
        pid => self(),
        mref => make_ref(),
        socket_pid => undefined,
        activity => Activity,
        activity_seq => Seq
    }.

visible_activity_most_recent_wins_test() ->
    Older = #{<<"type">> => 0, <<"name">> => <<"Viejo">>},
    Newer = #{<<"type">> => 2, <<"name">> => <<"Nuevo">>},
    Sessions = #{
        <<"a">> => session_entry(online, Older, 10),
        <<"b">> => session_entry(online, Newer, 20)
    },
    ?assertEqual([Newer], presence_activity:visible_activity(Sessions)),
    %% The winning session clears or disconnects: the other is promoted.
    Cleared = Sessions#{<<"b">> => session_entry(online, undefined, 20)},
    ?assertEqual([Older], presence_activity:visible_activity(Cleared)),
    Removed = maps:remove(<<"b">>, Sessions),
    ?assertEqual([Older], presence_activity:visible_activity(Removed)).

visible_activity_hidden_states_test() ->
    Activity = #{<<"type">> => 0, <<"name">> => <<"Valorant">>},
    Other = #{<<"type">> => 3, <<"name">> => <<"Pelicula">>},
    InvisibleWinner = #{
        <<"a">> => session_entry(online, Other, 10),
        <<"b">> => session_entry(invisible, Activity, 20)
    },
    ?assertEqual([Other], presence_activity:visible_activity(InvisibleWinner)),
    OfflineWinner = #{
        <<"a">> => session_entry(online, Other, 10),
        <<"b">> => session_entry(offline, Activity, 20)
    },
    ?assertEqual([Other], presence_activity:visible_activity(OfflineWinner)),
    ?assertEqual([], presence_activity:visible_activity(#{})).

presence_session_activity_lifecycle_test() ->
    Dummy = spawn(fun() -> receive after infinity -> ok end end),
    Session = (session_entry(online, undefined, 0))#{pid => Dummy},
    State = #{sessions => #{<<"s">> => Session}},
    Activity = #{<<"type">> => 0, <<"name">> => <<"Valorant">>},
    Publish = #{
        session_id => <<"s">>,
        status => online,
        afk => false,
        mobile => false,
        <<"activities">> => [Activity]
    },
    {noreply, State1} = presence_session:handle_presence_update(Publish, State),
    ?assertEqual(
        [Activity],
        presence_activity:visible_activity(maps:get(sessions, State1))
    ),
    %% Omitting activities does not clear the published activity.
    Omit = maps:remove(<<"activities">>, Publish),
    {noreply, State2} = presence_session:handle_presence_update(Omit, State1),
    ?assertEqual(
        [Activity],
        presence_activity:visible_activity(maps:get(sessions, State2))
    ),
    %% [] clears it.
    Clear = Publish#{<<"activities">> => []},
    {noreply, State3} = presence_session:handle_presence_update(Clear, State2),
    ?assertEqual([], presence_activity:visible_activity(maps:get(sessions, State3))),
    exit(Dummy, kill),
    ok.

presence_payload_activities_test() ->
    Activity = #{<<"type">> => 0, <<"name">> => <<"Valorant">>},
    Online = presence_payload:build(#{}, online, false, false, null, [Activity]),
    ?assertEqual([Activity], maps:get(<<"activities">>, Online)),
    Offline = presence_payload:build(#{}, offline, false, false, null, [Activity]),
    ?assertEqual([], maps:get(<<"activities">>, Offline)),
    Invisible = presence_payload:build(#{}, invisible, false, false, null, [Activity]),
    ?assertEqual([], maps:get(<<"activities">>, Invisible)),
    Restricted = presence_payload:build(
        #{<<"profile_restricted">> => true}, online, false, false, null, [Activity]
    ),
    ?assertEqual([], maps:get(<<"activities">>, Restricted)).

presence_error_event_shape_test() ->
    ?assertEqual(0, constants:opcode_to_num(dispatch)),
    ?assertEqual(
        <<"PRESENCE_ERROR">>, constants:dispatch_event_atom(presence_error)
    ),
    Payload = presence_activity:error_payload(rate_limited, 1500),
    ?assertEqual(<<"rate_limited">>, maps:get(<<"code">>, Payload)),
    ?assertEqual(false, maps:get(<<"applied">>, Payload)),
    ?assertEqual(1.5, maps:get(<<"retry_after">>, Payload)).

sixth_presence_update_rate_limited_test() ->
    os:unsetenv("LARIXY_DISABLE_RATE_LIMITS"),
    State0 = #{
        rate_limit_state => #{events => [], op_events => #{}},
        peer_ip => undefined,
        session_pid => self()
    },
    State5 = lists:foldl(
        fun(_N, State) ->
            {ok, NewState} = gateway_handler_rate_limit:check_rate_limit(
                State, presence_update
            ),
            NewState
        end,
        State0,
        lists:seq(1, 5)
    ),
    {opcode_rate_limited, State6} = gateway_handler_rate_limit:check_rate_limit(
        State5, presence_update
    ),
    NowMs = erlang:system_time(millisecond),
    WithActivities = #{
        <<"op">> => 3,
        <<"d">> => #{<<"status">> => <<"online">>, <<"activities">> => [activity()]}
    },
    {notify, RetryAfterMs, Notified} =
        gateway_handler_rate_limit:presence_rate_limit_error(
            State6, WithActivities, NowMs
        ),
    ?assert(RetryAfterMs > 0 andalso RetryAfterMs =< 20000),
    %% At most one error per window.
    ?assertEqual(
        {skip, Notified},
        gateway_handler_rate_limit:presence_rate_limit_error(
            Notified, WithActivities, NowMs
        )
    ),
    %% Without activities the drop stays silent, as before.
    WithoutActivities = #{<<"op">> => 3, <<"d">> => #{<<"status">> => <<"online">>}},
    ?assertEqual(
        {skip, State6},
        gateway_handler_rate_limit:presence_rate_limit_error(
            State6, WithoutActivities, NowMs
        )
    ),
    %% A successful update re-arms the notice for the next episode.
    Cleared = gateway_handler_rate_limit:clear_presence_rate_limit_error(Notified),
    ?assertMatch(
        {notify, _, _},
        gateway_handler_rate_limit:presence_rate_limit_error(
            Cleared, WithActivities, NowMs
        )
    ).
