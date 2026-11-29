%% SPDX-License-Identifier: AGPL-3.0-or-later

-module(push_recipients).
-typing([eqwalizer]).

-export([filter_eligible/9, age_gate/2, is_age_restricted/1, counters/0]).

-define(CNT_FETCH_ATTEMPTS, push_blocked_ids_fetch_attempts).
-define(CNT_FETCH_FAILURES, push_blocked_ids_fetch_failures).
-define(CNT_SUPPRESSED, push_blocked_ids_suppressed).
-define(CNT_BUDGET_EXHAUSTED, push_blocked_ids_budget_exhausted).
-define(CNT_DND_FETCH_ATTEMPTS, push_dnd_fetch_attempts).
-define(CNT_DND_FETCH_FAILURES, push_dnd_fetch_failures).
-define(CNT_DND_SUPPRESSED, push_dnd_suppressed).
-define(CNT_DND_BUDGET_EXHAUSTED, push_dnd_budget_exhausted).
-define(MAX_FETCH_RPCS, 8).
-define(DEFAULT_FETCH_USERS, 2000).
-define(MAX_FETCH_USERS, 5000).
-define(DEFAULT_FETCH_CHUNK, 500).
-define(MIN_FETCH_CHUNK, 50).
-define(MAX_FETCH_CHUNK, 1000).

-spec filter_eligible(
    [integer()],
    integer(),
    integer(),
    integer(),
    map(),
    integer(),
    map(),
    map(),
    map() | undefined
) -> [integer()].
filter_eligible(
    UserIds,
    AuthorId,
    GuildId,
    ChannelId,
    MessageData,
    GuildDefaultNotifications,
    UserRolesMap,
    ConnectedUsers,
    SuppliedMetadata
) ->
    LargeGuildMetadata = resolve_large_guild_metadata(GuildId, SuppliedMetadata),
    Candidates = drop_dnd_recipients(
        drop_blocked_recipients(UserIds, AuthorId, #{}), #{}
    ),
    push_eligibility:prefetch_user_guild_settings(Candidates, AuthorId, GuildId),
    EligibleUsers = lists:filter(
        fun(UserId) ->
            push_eligibility:is_eligible_for_push(
                UserId,
                AuthorId,
                GuildId,
                ChannelId,
                MessageData,
                GuildDefaultNotifications,
                UserRolesMap,
                ConnectedUsers,
                LargeGuildMetadata
            )
        end,
        Candidates
    ),
    Unblocked = drop_blocked_recipients(
        EligibleUsers, AuthorId, fetch_missing_blocked_ids(EligibleUsers)
    ),
    Undisturbed = drop_dnd_recipients(Unblocked, fetch_missing_user_statuses(Unblocked)),
    age_gate(MessageData, Undisturbed).

-spec age_gate(map(), [integer()]) -> [integer()].
age_gate(MessageData, UserIds) ->
    case is_age_restricted(MessageData) of
        true -> adult_recipients(UserIds);
        false -> UserIds
    end.

-spec is_age_restricted(map()) -> boolean().
is_age_restricted(#{<<"__push_mature">> := true}) -> true;
is_age_restricted(#{<<"channel_nsfw">> := true}) -> true;
is_age_restricted(_MessageData) -> false.

-spec adult_recipients([integer()]) -> [integer()].
adult_recipients([]) ->
    [];
adult_recipients(UserIds) ->
    Chunks = chunk_user_ids(UserIds, blocked_ids_fetch_chunk(), []),
    lists:append([adult_recipients_chunk(Chunk) || Chunk <- Chunks]).

-spec adult_recipients_chunk([integer()]) -> [integer()].
adult_recipients_chunk(UserIds) ->
    Request = #{
        <<"type">> => <<"get_users_adult_content_allowed">>,
        <<"user_ids">> => [integer_to_binary(UserId) || UserId <- UserIds]
    },
    case rpc_client:call(Request) of
        {ok, #{<<"user_ids">> := Allowed}} when is_list(Allowed) ->
            AllowedIds = lists:filtermap(fun snowflake_id:filter/1, Allowed),
            [UserId || UserId <- UserIds, lists:member(UserId, AllowedIds)];
        _ ->
            []
    end.

-spec resolve_large_guild_metadata(integer(), map() | undefined) -> map() | undefined.
resolve_large_guild_metadata(0, _SuppliedMetadata) ->
    undefined;
resolve_large_guild_metadata(GuildId, SuppliedMetadata) ->
    supplied_or_local_metadata(GuildId, SuppliedMetadata).

-spec supplied_or_local_metadata(integer(), map() | undefined) -> map() | undefined.
supplied_or_local_metadata(GuildId, undefined) ->
    large_guild_metadata_local(GuildId);
supplied_or_local_metadata(_GuildId, SuppliedMetadata) when is_map(SuppliedMetadata) ->
    SuppliedMetadata;
supplied_or_local_metadata(GuildId, _SuppliedMetadata) ->
    large_guild_metadata_local(GuildId).

-spec large_guild_metadata_local(integer()) -> map() | undefined.
large_guild_metadata_local(GuildId) ->
    push_eligibility_checks:get_guild_large_metadata(GuildId).

-spec drop_blocked_recipients([integer()], integer(), #{integer() => [integer()]}) ->
    [integer()].
drop_blocked_recipients(UserIds, AuthorId, Fetched) ->
    Kept = lists:filter(
        fun(UserId) -> not is_blocked_recipient(UserId, AuthorId, Fetched) end,
        UserIds
    ),
    count_suppressed(length(UserIds) - length(Kept)),
    Kept.

-spec is_blocked_recipient(integer(), integer(), #{integer() => [integer()]}) -> boolean().
is_blocked_recipient(UserId, AuthorId, Fetched) ->
    lists:member(AuthorId, maps:get(UserId, Fetched, [])) orelse
        push_eligibility:is_user_blocked(UserId, AuthorId).

-spec count_suppressed(non_neg_integer()) -> ok.
count_suppressed(0) ->
    ok;
count_suppressed(Suppressed) ->
    push_worker_pool:bump_counter(?CNT_SUPPRESSED, Suppressed).

-spec fetch_missing_blocked_ids([integer()]) -> #{integer() => [integer()]}.
fetch_missing_blocked_ids(UserIds) ->
    case missing_blocked_ids(UserIds) of
        [] -> #{};
        Missing -> fetch_blocked_ids_within_budget(Missing)
    end.

-spec missing_blocked_ids([integer()]) -> [integer()].
missing_blocked_ids(UserIds) ->
    lists:usort(lists:filter(fun is_blocked_ids_cache_miss/1, UserIds)).

-spec is_blocked_ids_cache_miss(integer()) -> boolean().
is_blocked_ids_cache_miss(UserId) ->
    push_ets_cache:get_blocked_ids(UserId) =:= undefined.

-spec fetch_blocked_ids_within_budget([integer()]) -> #{integer() => [integer()]}.
fetch_blocked_ids_within_budget(Missing) ->
    {Budget, ChunkSize} = blocked_ids_fetch_budget(),
    Budgeted = lists:sublist(Missing, Budget),
    count_budget_exhausted(length(Missing) - length(Budgeted)),
    Fill = push_ets_cache:reserve_blocked_ids(Budgeted),
    try
        fetch_blocked_ids_chunks(chunk_user_ids(Budgeted, ChunkSize, []), Fill, #{})
    catch
        Class:Reason -> blocked_ids_fetch_crashed(Class, Reason)
    after
        push_ets_cache:release(Fill)
    end.

-spec blocked_ids_fetch_crashed(throw | error | exit, term()) -> #{}.
blocked_ids_fetch_crashed(Class, Reason) ->
    push_worker_pool:bump_counter(?CNT_FETCH_FAILURES, 1),
    logger:debug("Push: blocked id fetch crashed", #{class => Class, reason => Reason}),
    #{}.

-spec blocked_ids_fetch_budget() -> {pos_integer(), pos_integer()}.
blocked_ids_fetch_budget() ->
    ChunkSize = blocked_ids_fetch_chunk(),
    MaxUsers = blocked_ids_fetch_max_users(),
    {min(MaxUsers, ChunkSize * ?MAX_FETCH_RPCS), ChunkSize}.

-spec count_budget_exhausted(non_neg_integer()) -> ok.
count_budget_exhausted(0) ->
    ok;
count_budget_exhausted(Skipped) ->
    push_worker_pool:bump_counter(?CNT_BUDGET_EXHAUSTED, Skipped).

-spec fetch_blocked_ids_chunks(
    [[integer()]], push_ets_cache:fill(), #{integer() => [integer()]}
) -> #{integer() => [integer()]}.
fetch_blocked_ids_chunks([], _Fill, Fetched) ->
    Fetched;
fetch_blocked_ids_chunks([Chunk | Rest], Fill, Fetched) ->
    case fetch_blocked_ids_chunk(Chunk, Fill) of
        {ok, ChunkFetched} ->
            fetch_blocked_ids_chunks(Rest, Fill, maps:merge(Fetched, ChunkFetched));
        error ->
            Fetched
    end.

-spec chunk_user_ids([integer()], pos_integer(), [[integer()]]) -> [[integer()]].
chunk_user_ids([], _ChunkSize, Acc) ->
    lists:reverse(Acc);
chunk_user_ids(UserIds, ChunkSize, Acc) ->
    Chunk = lists:sublist(UserIds, ChunkSize),
    chunk_user_ids(drop_prefix(UserIds, ChunkSize), ChunkSize, [Chunk | Acc]).

-spec drop_prefix([integer()], non_neg_integer()) -> [integer()].
drop_prefix(UserIds, 0) ->
    UserIds;
drop_prefix([], _N) ->
    [];
drop_prefix([_UserId | Rest], N) ->
    drop_prefix(Rest, N - 1).

-spec fetch_blocked_ids_chunk([integer()], push_ets_cache:fill()) ->
    {ok, #{integer() => [integer()]}} | error.
fetch_blocked_ids_chunk([], _Fill) ->
    {ok, #{}};
fetch_blocked_ids_chunk(UserIds, Fill) ->
    push_worker_pool:bump_counter(?CNT_FETCH_ATTEMPTS, 1),
    Request = #{
        <<"type">> => <<"get_user_blocked_ids">>,
        <<"user_ids">> => [integer_to_binary(UserId) || UserId <- UserIds]
    },
    case rpc_client:call(Request) of
        {ok, Data} ->
            {ok, cache_blocked_ids_response(UserIds, Data, Fill)};
        {error, Reason} ->
            fetch_blocked_ids_failed(Reason, length(UserIds))
    end.

-spec fetch_blocked_ids_failed(term(), non_neg_integer()) -> error.
fetch_blocked_ids_failed(Reason, UserCount) ->
    push_worker_pool:bump_counter(?CNT_FETCH_FAILURES, 1),
    logger:debug("Push: blocked id fetch failed", #{
        reason => Reason, user_count => UserCount
    }),
    error.

-spec cache_blocked_ids_response([integer()], map(), push_ets_cache:fill()) ->
    #{integer() => [integer()]}.
cache_blocked_ids_response(UserIds, Data, Fill) ->
    maps:from_list([{UserId, cache_blocked_ids_entry(UserId, Data, Fill)} || UserId <- UserIds]).

-spec cache_blocked_ids_entry(integer(), map(), push_ets_cache:fill()) -> [integer()].
cache_blocked_ids_entry(UserId, Data, Fill) ->
    BlockedIds = blocked_ids_from_response(maps:get(integer_to_binary(UserId), Data, [])),
    ok = push_ets_cache:put_blocked_ids_fetched(UserId, BlockedIds, Fill),
    BlockedIds.

-spec blocked_ids_from_response(term()) -> [integer()].
blocked_ids_from_response(Values) when is_list(Values) ->
    lists:filtermap(fun snowflake_id:filter/1, Values);
blocked_ids_from_response(_Values) ->
    [].

-spec drop_dnd_recipients([integer()], #{integer() => binary()}) -> [integer()].
drop_dnd_recipients(UserIds, Fetched) ->
    Kept = lists:filter(
        fun(UserId) -> not is_dnd_recipient(UserId, Fetched) end,
        UserIds
    ),
    count_dnd_suppressed(length(UserIds) - length(Kept)),
    Kept.

-spec is_dnd_recipient(integer(), #{integer() => binary()}) -> boolean().
is_dnd_recipient(UserId, Fetched) ->
    maps:get(UserId, Fetched, undefined) =:= <<"dnd">> orelse
        push_eligibility:is_user_dnd(UserId).

-spec count_dnd_suppressed(non_neg_integer()) -> ok.
count_dnd_suppressed(0) ->
    ok;
count_dnd_suppressed(Suppressed) ->
    push_worker_pool:bump_counter(?CNT_DND_SUPPRESSED, Suppressed).

-spec fetch_missing_user_statuses([integer()]) -> #{integer() => binary()}.
fetch_missing_user_statuses(UserIds) ->
    case missing_user_statuses(UserIds) of
        [] -> #{};
        Missing -> fetch_user_statuses_within_budget(Missing)
    end.

-spec missing_user_statuses([integer()]) -> [integer()].
missing_user_statuses(UserIds) ->
    lists:usort(lists:filter(fun is_user_status_cache_miss/1, UserIds)).

-spec is_user_status_cache_miss(integer()) -> boolean().
is_user_status_cache_miss(UserId) ->
    push_ets_cache:get_user_status(UserId) =:= undefined.

-spec fetch_user_statuses_within_budget([integer()]) -> #{integer() => binary()}.
fetch_user_statuses_within_budget(Missing) ->
    {Budget, ChunkSize} = dnd_fetch_budget(),
    Budgeted = lists:sublist(Missing, Budget),
    count_dnd_budget_exhausted(length(Missing) - length(Budgeted)),
    Fill = push_ets_cache:reserve_user_statuses(Budgeted),
    try
        fetch_user_statuses_chunks(chunk_user_ids(Budgeted, ChunkSize, []), Fill, #{})
    catch
        Class:Reason -> user_status_fetch_crashed(Class, Reason)
    after
        push_ets_cache:release(Fill)
    end.

-spec user_status_fetch_crashed(throw | error | exit, term()) -> #{}.
user_status_fetch_crashed(Class, Reason) ->
    push_worker_pool:bump_counter(?CNT_DND_FETCH_FAILURES, 1),
    logger:debug("Push: user status fetch crashed", #{class => Class, reason => Reason}),
    #{}.

-spec dnd_fetch_budget() -> {pos_integer(), pos_integer()}.
dnd_fetch_budget() ->
    ChunkSize = dnd_fetch_chunk(),
    MaxUsers = dnd_fetch_max_users(),
    {min(MaxUsers, ChunkSize * ?MAX_FETCH_RPCS), ChunkSize}.

-spec count_dnd_budget_exhausted(non_neg_integer()) -> ok.
count_dnd_budget_exhausted(0) ->
    ok;
count_dnd_budget_exhausted(Skipped) ->
    push_worker_pool:bump_counter(?CNT_DND_BUDGET_EXHAUSTED, Skipped).

-spec fetch_user_statuses_chunks(
    [[integer()]], push_ets_cache:fill(), #{integer() => binary()}
) -> #{integer() => binary()}.
fetch_user_statuses_chunks([], _Fill, Fetched) ->
    Fetched;
fetch_user_statuses_chunks([Chunk | Rest], Fill, Fetched) ->
    case fetch_user_statuses_chunk(Chunk, Fill) of
        {ok, ChunkFetched} ->
            fetch_user_statuses_chunks(Rest, Fill, maps:merge(Fetched, ChunkFetched));
        error ->
            Fetched
    end.

-spec fetch_user_statuses_chunk([integer()], push_ets_cache:fill()) ->
    {ok, #{integer() => binary()}} | error.
fetch_user_statuses_chunk([], _Fill) ->
    {ok, #{}};
fetch_user_statuses_chunk(UserIds, Fill) ->
    push_worker_pool:bump_counter(?CNT_DND_FETCH_ATTEMPTS, 1),
    Request = #{
        <<"type">> => <<"get_user_statuses">>,
        <<"user_ids">> => [integer_to_binary(UserId) || UserId <- UserIds]
    },
    case rpc_client:call(Request) of
        {ok, Data} ->
            {ok, cache_user_statuses_response(UserIds, Data, Fill)};
        {error, Reason} ->
            fetch_user_statuses_failed(Reason, length(UserIds))
    end.

-spec fetch_user_statuses_failed(term(), non_neg_integer()) -> error.
fetch_user_statuses_failed(Reason, UserCount) ->
    push_worker_pool:bump_counter(?CNT_DND_FETCH_FAILURES, 1),
    logger:debug("Push: user status fetch failed", #{
        reason => Reason, user_count => UserCount
    }),
    error.

-spec cache_user_statuses_response([integer()], map(), push_ets_cache:fill()) ->
    #{integer() => binary()}.
cache_user_statuses_response(UserIds, Data, Fill) ->
    maps:from_list([{UserId, cache_user_status_entry(UserId, Data, Fill)} || UserId <- UserIds]).

-spec cache_user_status_entry(integer(), map(), push_ets_cache:fill()) -> binary().
cache_user_status_entry(UserId, Data, Fill) ->
    Status = user_status_from_response(maps:get(integer_to_binary(UserId), Data, undefined)),
    ok = push_ets_cache:put_user_status_fetched(UserId, Status, Fill),
    Status.

-spec user_status_from_response(term()) -> binary().
user_status_from_response(Status) when is_binary(Status) ->
    Status;
user_status_from_response(_Status) ->
    <<"online">>.

-spec dnd_fetch_max_users() -> pos_integer().
dnd_fetch_max_users() ->
    Value = push_utils:app_pos_integer(push_dnd_fetch_max_users, ?DEFAULT_FETCH_USERS),
    min(Value, ?MAX_FETCH_USERS).

-spec dnd_fetch_chunk() -> pos_integer().
dnd_fetch_chunk() ->
    Value = push_utils:app_pos_integer(push_dnd_fetch_chunk, ?DEFAULT_FETCH_CHUNK),
    min(max(Value, ?MIN_FETCH_CHUNK), ?MAX_FETCH_CHUNK).

-spec blocked_ids_fetch_max_users() -> pos_integer().
blocked_ids_fetch_max_users() ->
    Value = push_utils:app_pos_integer(push_blocked_ids_fetch_max_users, ?DEFAULT_FETCH_USERS),
    min(Value, ?MAX_FETCH_USERS).

-spec blocked_ids_fetch_chunk() -> pos_integer().
blocked_ids_fetch_chunk() ->
    Value = push_utils:app_pos_integer(push_blocked_ids_fetch_chunk, ?DEFAULT_FETCH_CHUNK),
    min(max(Value, ?MIN_FETCH_CHUNK), ?MAX_FETCH_CHUNK).

-spec counters() -> map().
counters() ->
    #{
        blocked_ids_fetch_attempts => push_worker_pool:read_counter(?CNT_FETCH_ATTEMPTS),
        blocked_ids_fetch_failures => push_worker_pool:read_counter(?CNT_FETCH_FAILURES),
        blocked_ids_suppressed => push_worker_pool:read_counter(?CNT_SUPPRESSED),
        blocked_ids_budget_exhausted => push_worker_pool:read_counter(?CNT_BUDGET_EXHAUSTED),
        dnd_fetch_attempts => push_worker_pool:read_counter(?CNT_DND_FETCH_ATTEMPTS),
        dnd_fetch_failures => push_worker_pool:read_counter(?CNT_DND_FETCH_FAILURES),
        dnd_suppressed => push_worker_pool:read_counter(?CNT_DND_SUPPRESSED),
        dnd_budget_exhausted => push_worker_pool:read_counter(?CNT_DND_BUDGET_EXHAUSTED)
    }.
