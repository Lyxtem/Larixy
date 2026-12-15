%% SPDX-License-Identifier: AGPL-3.0-or-later

-module(presence_session).
-typing([eqwalizer]).

-export([
    handle_session_connect/3,
    handle_presence_update/2,
    dispatch_sessions_replace/1,
    notify_sessions_guild_join/2,
    notify_sessions_guild_leave/2,
    notify_sessions/2,
    find_session_by_ref/2
]).

-export_type([session_id/0, state/0, connect_request/0, update_request/0, session_ref_map/0]).

-type session_id() :: binary().
-type status() :: online | offline | idle | dnd | invisible.
-type session_entry() :: #{
    session_id := session_id(),
    status := status(),
    afk := boolean(),
    mobile := boolean(),
    pid := pid(),
    mref := reference(),
    socket_pid := pid() | undefined,
    activity => presence_activity:activity() | undefined,
    activity_published_at => integer() | undefined,
    activity_seq => integer()
}.
-type sessions() :: #{session_id() => session_entry()}.
-type state() :: #{sessions := sessions(), _ => _}.
-type connect_request() :: map().
-type update_request() :: map().
-type session_ref_map() :: #{session_id() => map()}.

-spec handle_session_connect(connect_request(), pid(), state()) ->
    {reply, {ok, [map()]}, state()}.
handle_session_connect(Request, Pid, State0) ->
    #{session_id := SessionId0} = Request,
    State = merge_guild_ids(maps:get(guild_ids, Request, []), State0),
    SessionId = normalize_session_id(SessionId0),
    Status = normalize_status(maps:get(status, Request, offline)),
    Afk = normalize_boolean(maps:get(afk, Request, false)),
    Mobile = normalize_boolean(maps:get(mobile, Request, false)),
    SocketPid = normalize_socket_pid(maps:get(socket_pid, Request, undefined)),
    Sessions = maps:get(sessions, State),
    case maps:get(SessionId, Sessions, undefined) of
        undefined ->
            Ref = monitor(process, Pid),
            SessionEntry = #{
                session_id => SessionId,
                status => Status,
                afk => Afk,
                mobile => Mobile,
                pid => Pid,
                mref => Ref,
                socket_pid => SocketPid
            },
            NewSessions = Sessions#{SessionId => SessionEntry},
            NewState = State#{sessions => NewSessions},
            SessionsData = presence_status:collect_sessions_for_replace(
                presence_status:effective_sessions(NewState)
            ),
            dispatch_sessions_replace_to(
                [P || #{pid := P} <- maps:values(Sessions), P =/= Pid], SessionsData
            ),
            {reply, {ok, SessionsData}, NewState};
        Existing ->
            {UpdatedSession, NewState0} = refresh_existing_session(
                Existing, Pid, Status, Afk, Mobile, SocketPid, State
            ),
            NewSessions = Sessions#{SessionId => UpdatedSession},
            NewState = NewState0#{sessions => NewSessions},
            SessionsData = presence_status:collect_sessions_for_replace(
                presence_status:effective_sessions(NewState)
            ),
            {reply, {ok, SessionsData}, NewState}
    end.

-spec merge_guild_ids(term(), state()) -> state().
merge_guild_ids([_ | _] = GuildIds, #{guild_ids := Known} = State) ->
    State#{guild_ids := maps:merge(Known, presence_targets:map_from_ids(GuildIds))};
merge_guild_ids(_GuildIds, State) ->
    State.

-spec refresh_existing_session(
    session_entry(), pid(), status(), boolean(), boolean(), pid() | undefined, state()
) -> {session_entry(), state()}.
refresh_existing_session(Existing, Pid, Status, Afk, Mobile, SocketPid, State) ->
    {Ref, State1} = refresh_monitor(Existing, Pid, State),
    {
        Existing#{
            status => Status,
            afk => Afk,
            mobile => Mobile,
            pid => Pid,
            mref => Ref,
            socket_pid => SocketPid
        },
        State1
    }.

-spec refresh_monitor(session_entry(), pid(), state()) -> {reference(), state()}.
refresh_monitor(#{pid := Pid, mref := Ref}, Pid, State) when is_reference(Ref) ->
    {Ref, State};
refresh_monitor(Existing, Pid, State) ->
    case maps:get(mref, Existing, undefined) of
        Ref when is_reference(Ref) -> erlang:demonitor(Ref, [flush]);
        _ -> ok
    end,
    {monitor(process, Pid), State}.

-spec handle_presence_update(update_request(), state()) -> {noreply, state()}.
handle_presence_update(Request, State) ->
    #{session_id := SessionId0} = Request,
    SessionId = normalize_session_id(SessionId0),
    Status = normalize_status(maps:get(status, Request, offline)),
    Sessions = maps:get(sessions, State),
    case maps:get(SessionId, Sessions, undefined) of
        undefined ->
            {noreply, State};
        Session ->
            Afk = normalize_boolean(maps:get(afk, Request, maps:get(afk, Session, false))),
            Mobile = normalize_boolean(
                maps:get(mobile, Request, maps:get(mobile, Session, false))
            ),
            handle_session_presence_change(
                SessionId, Session, Status, Afk, Mobile, Request, Sessions, State
            )
    end.

-spec handle_session_presence_change(
    session_id(),
    session_entry(),
    status(),
    boolean(),
    boolean(),
    update_request(),
    sessions(),
    state()
) -> {noreply, state()}.
handle_session_presence_change(
    SessionId, Session, Status, Afk, Mobile, Request, Sessions, State
) ->
    UpdatedSession0 = apply_activity_update(Session, Status, Request),
    UpdatedSession = UpdatedSession0#{status => Status, afk => Afk, mobile => Mobile},
    NewSessions = Sessions#{SessionId => UpdatedSession},
    NewState = State#{sessions => NewSessions},
    case session_presence_changed(Session, Status, Afk, Mobile) of
        true -> dispatch_sessions_replace(NewState);
        false -> ok
    end,
    {noreply, NewState}.

%% Omitting activities keeps the published activity, [] clears it, and a
%% published activity records when it was published so the most recent
%% one across sessions wins. Going offline clears the session activity;
%% invisible only hides it while it lasts.
-spec apply_activity_update(session_entry(), status(), update_request()) -> session_entry().
apply_activity_update(Session, offline, _Request) ->
    clear_activity(Session);
apply_activity_update(Session, _Status, Request) ->
    case maps:find(<<"activities">>, Request) of
        error -> Session;
        {ok, []} -> clear_activity(Session);
        {ok, [Activity]} when is_map(Activity) -> publish_activity(Session, Activity);
        {ok, _Other} -> Session
    end.

-spec publish_activity(session_entry(), presence_activity:activity()) -> session_entry().
publish_activity(Session, Activity) ->
    Session#{
        activity => Activity,
        activity_published_at => erlang:system_time(millisecond),
        activity_seq => erlang:unique_integer([monotonic, positive])
    }.

-spec clear_activity(session_entry()) -> session_entry().
clear_activity(Session) ->
    Session#{activity => undefined, activity_published_at => undefined}.

-spec session_presence_changed(session_entry(), status(), boolean(), boolean()) -> boolean().
session_presence_changed(Session, Status, Afk, Mobile) ->
    maps:get(status, Session) =/= Status orelse
        maps:get(afk, Session, false) =/= Afk orelse
        maps:get(mobile, Session, false) =/= Mobile.

-spec dispatch_sessions_replace(state()) -> ok.
dispatch_sessions_replace(State) ->
    Sessions = maps:get(sessions, State),
    SessionsData = presence_status:collect_sessions_for_replace(
        presence_status:effective_sessions(State)
    ),
    dispatch_sessions_replace_to(
        [maps:get(pid, S) || S <- maps:values(Sessions)], SessionsData
    ).

-spec dispatch_sessions_replace_to([term()], [map()]) -> ok.
dispatch_sessions_replace_to(SessionPids, SessionsData) ->
    gateway_dispatch_relay:dispatch_many(
        [Pid || Pid <- SessionPids, is_pid(Pid)], sessions_replace, SessionsData, 0
    ),
    ok.

-spec notify_sessions_guild_join(integer(), state()) -> ok.
notify_sessions_guild_join(GuildId, State) ->
    notify_sessions({guild_join, GuildId}, State).

-spec notify_sessions_guild_leave(integer(), state()) -> ok.
notify_sessions_guild_leave(GuildId, State) ->
    notify_sessions({guild_leave, GuildId}, State).

-spec notify_sessions(term(), state()) -> ok.
notify_sessions(Msg, State) ->
    Sessions = maps:get(sessions, State),
    lists:foreach(
        fun
            (#{pid := Pid}) when is_pid(Pid) -> _ = shard_utils:safe_cast(Pid, Msg);
            (_) -> ok
        end,
        maps:values(Sessions)
    ).

-spec find_session_by_ref(reference(), session_ref_map()) -> {ok, session_id()} | not_found.
find_session_by_ref(Ref, Sessions) ->
    maps:fold(
        fun
            (SessionId, #{mref := MRef}, _) when MRef =:= Ref -> {ok, SessionId};
            (_, _, Acc) -> Acc
        end,
        not_found,
        Sessions
    ).

-spec normalize_session_id(term()) -> session_id().
normalize_session_id(SessionId) when is_binary(SessionId) ->
    SessionId;
normalize_session_id(SessionId) ->
    case type_conv:to_binary(SessionId) of
        Bin when is_binary(Bin) -> Bin;
        undefined -> <<>>
    end.

-spec normalize_status(term()) -> status().
normalize_status(online) -> online;
normalize_status(offline) -> offline;
normalize_status(idle) -> idle;
normalize_status(dnd) -> dnd;
normalize_status(invisible) -> invisible;
normalize_status(_) -> offline.

-spec normalize_boolean(term()) -> boolean().
normalize_boolean(true) -> true;
normalize_boolean(_) -> false.

-spec normalize_socket_pid(term()) -> pid() | undefined.
normalize_socket_pid(Pid) when is_pid(Pid) -> Pid;
normalize_socket_pid(_) -> undefined.
