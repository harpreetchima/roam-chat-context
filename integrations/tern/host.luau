--!strict
-- A small, read-only Roam picker. Search results are previews; selecting a
-- result resolves it again so the clipboard receives the complete context
-- string produced by the shared helper.

local ui = tern.ui

local SEARCH_DEBOUNCE_MS = 160
local PROCESS_TIMEOUT_MS = 10 * 1000
local MAX_HITS = 32
local MAX_ERROR = 320
local MAX_FRAGMENT_LENGTH = 160

type Hit = {
	kind: string,
	graph: string,
	uid: string,
	title: string,
	text: string,
}

type State = {
	cx: BlockCx,
	project: string,
	kind: string,
	query: string,
	caret: number,
	hits: { Hit },
	selected: number?,
	resolved: Hit?,
	loading: boolean,
	problem: string?,
	problem_detail: string?,
	request: number,
	timer: TimerHandle?,
	closed: boolean,
}

local function trim(text: string): string
	local value = string.gsub(text, "^%s+", "")
	return string.gsub(value, "%s+$", "")
end

-- The shortcuts open a block or page picker directly, but the prefixes make
-- the same choice available after the picker is already beside a draft.
local function query_mode(query: string, fallback: string): (string, string)
	local prefix = string.sub(query, 1, 2)
	if prefix == "((" then
		return "block", string.sub(query, 3)
	elseif prefix == "[[" then
		return "page", string.sub(query, 3)
	end
	return fallback, query
end

local function clip(text: string, max_bytes: number): string
	text = trim(text)
	text = string.gsub(text, "%s+", " ")
	if #text <= max_bytes then
		return text
	end
	return string.sub(text, 1, max_bytes - 1) .. "…"
end

local function valid_graph(value: any): boolean
	return type(value) == "string"
		and #value >= 1
		and #value <= 100
		and string.match(value, "^[%w_-]+$") ~= nil
end

local function valid_uid(value: any): boolean
	return type(value) == "string"
		and #value >= 1
		and #value <= 128
		and string.match(value, "^[%w_-]+$") ~= nil
end

local function process_error(result: ProcessResult, action: string): (string, string)
	if result.timed_out then
		return "roam-picker timed out", "The " .. action .. " request took longer than 10 seconds."
	end
	local detail = clip(result.stderr or "", MAX_ERROR)
	if detail == "" then
		detail = "roam-picker exited with status " .. tostring(result.status) .. "."
	end
	return "roam-picker could not " .. action, detail
end

local function parse_hits(stdout: string, expected_kind: string): ({ Hit }?, string?)
	local ok, value = pcall(tern.json.decode, stdout)
	if not ok or type(value) ~= "table" or type(value.hits) ~= "table" then
		return nil, "roam-picker returned invalid JSON."
	end

	local hits: { Hit } = {}
	for _, raw in value.hits do
		if #hits >= MAX_HITS then
			break
		end
		if type(raw) ~= "table"
			or raw.kind ~= expected_kind
			or not valid_graph(raw.graph)
			or not valid_uid(raw.uid)
			or type(raw.title) ~= "string"
			or type(raw.text) ~= "string"
		then
			return nil, "roam-picker returned an invalid result."
		end
		table.insert(hits, {
			kind = expected_kind,
			graph = raw.graph,
			uid = raw.uid,
			title = raw.title,
			text = raw.text,
		})
	end
	return hits, nil
end

local function selected_hit(state: State): Hit?
	if state.selected then
		return state.hits[state.selected]
	end
	return nil
end

local function selected_key(index: number): string
	return "hit-" .. tostring(index)
end

local function index_from_item(item: string): number?
	local value = string.match(item, "hit%-(%d+)$")
	if not value then
		return nil
	end
	local index = tonumber(value)
	if not index or index < 1 then
		return nil
	end
	return index
end

local function alive(state: State, request: number?): boolean
	return not state.closed and (request == nil or state.request == request)
end

local function render(state: State)
	if alive(state) then
		state.cx:render()
	end
end

local function run_search(state: State)
	local kind, raw_fragment = query_mode(state.query, state.kind)
	state.kind = kind
	local fragment = trim(raw_fragment)
	if state.closed or #fragment < 2 or #fragment > MAX_FRAGMENT_LENGTH then
		state.loading = false
		state.hits = {}
		state.selected = nil
		state.resolved = nil
		render(state)
		return
	end

	state.request += 1
	local request = state.request
	state.loading = true
	state.problem = nil
	state.problem_detail = nil
	state.hits = {}
	state.selected = nil
	state.resolved = nil
	render(state)

	local argv = { "roam-picker", "search", state.kind, fragment }
	local started, err = pcall(function()
		-- Pass untrusted query text as one argv element. No shell is involved.
		tern.process.run(
			argv,
			{ cwd = state.project, timeout_ms = PROCESS_TIMEOUT_MS, env = { LC_ALL = "C", NO_COLOR = "1" } },
			function(result: ProcessResult)
				if not alive(state, request) then
					return
				end
				state.loading = false
				if result.status ~= 0 or result.timed_out then
					state.problem, state.problem_detail = process_error(result, "search")
					state.cx:status("error", { msg = state.problem })
					render(state)
					return
				end
				local hits, parse_error = parse_hits(result.stdout, state.kind)
				if not hits then
					state.problem = parse_error
					state.problem_detail = "Run `roam-picker allow GRAPH` from the project root when a graph is not permitted."
					state.cx:status("error", { msg = state.problem })
				else
					state.hits = hits
					state.selected = if #hits > 0 then 1 else nil
					state.cx:status(nil)
				end
				render(state)
			end
		)
	end)
	if not started and alive(state, request) then
		state.loading = false
		state.problem = "Could not start roam-picker"
		state.problem_detail = clip(tostring(err), MAX_ERROR)
		state.cx:status("error", { msg = state.problem })
		render(state)
	end
end

local function schedule_search(state: State)
	if state.timer then
		state.timer:cancel()
		state.timer = nil
	end
	state.request += 1
	state.loading = false
	state.problem = nil
	state.problem_detail = nil
	state.hits = {}
	state.selected = nil
	state.resolved = nil
	local kind, raw_fragment = query_mode(state.query, state.kind)
	state.kind = kind
	local fragment = trim(raw_fragment)
	if #fragment < 2 or #fragment > MAX_FRAGMENT_LENGTH then
		render(state)
		return
	end
	state.timer = tern.timer(SEARCH_DEBOUNCE_MS, function()
		if state.closed then
			return
		end
		state.timer = nil
		run_search(state)
	end)
	render(state)
end

local function resolve_selected(state: State, copy_after: boolean)
	local hit = selected_hit(state)
	if not hit or state.closed then
		return
	end
	state.request += 1
	local request = state.request
	state.loading = true
	state.problem = nil
	state.problem_detail = nil
	render(state)

	local argv = { "roam-picker", "resolve", state.kind, hit.graph, hit.uid }
	local started, err = pcall(function()
		-- Graph and UID also remain separate argv values; neither is shell code.
		tern.process.run(
			argv,
			{ cwd = state.project, timeout_ms = PROCESS_TIMEOUT_MS, env = { LC_ALL = "C", NO_COLOR = "1" } },
			function(result: ProcessResult)
				if not alive(state, request) then
					return
				end
				state.loading = false
				if result.status ~= 0 or result.timed_out then
					state.problem, state.problem_detail = process_error(result, "resolve this result")
					state.cx:status("error", { msg = state.problem })
					render(state)
					return
				end
				local ok, value = pcall(tern.json.decode, result.stdout)
				if not ok or type(value) ~= "table" or type(value.copy) ~= "string" or value.copy == "" then
					state.problem = "roam-picker returned no clipboard text."
					state.problem_detail = "The selected result may have disappeared; search again."
					state.cx:status("error", { msg = state.problem })
					render(state)
					return
				end
				local resolved_hits, parse_error = parse_hits(result.stdout, state.kind)
				if not resolved_hits or #resolved_hits ~= 1
					or resolved_hits[1].uid ~= hit.uid or resolved_hits[1].graph ~= hit.graph
				then
					state.problem = parse_error or "The reference changed."
					state.problem_detail = "Search again to refresh this result."
					state.cx:status("error", { msg = state.problem })
					render(state)
					return
				end
				state.resolved = resolved_hits[1]
				state.cx:status(nil)
				if copy_after then
					state.cx:copy(value.copy)
					state.problem = nil
					state.problem_detail = "Copied to the clipboard. Your draft was not submitted."
				end
				render(state)
			end
		)
	end)
	if not started and alive(state, request) then
		state.loading = false
		state.problem = "Could not start roam-picker"
		state.problem_detail = clip(tostring(err), MAX_ERROR)
		state.cx:status("error", { msg = state.problem })
		render(state)
	end
end

local function copy_selected(state: State)
	local hit = selected_hit(state)
	if not hit then
		return
	end
	-- Resolve again before copying, even when a preview is open. Access
	-- might have been revoked since the selection changed.
	resolve_selected(state, true)
end

local function result_list(state: State): Node
	local items: { Item } = {}
	for _, hit in state.hits do
		local label: { Span | string } = {
			ui.span(hit.title, "strong"),
			ui.span("  " .. hit.graph, "muted"),
		}
		local detail = if state.kind == "block" then clip(hit.text, 180) else "Page · " .. hit.uid
		table.insert(items, { label = label, detail = detail, icon = "search" })
	end
	local list = ui.list(items)
	local children = list.c or {}
	for i, _ in state.hits do
		local props: { [string]: any } = children[i].p or {}
		props.key = selected_key(i)
		children[i].p = props
	end
	local props: { [string]: any } = list.p or {}
	props.key = "results"
	props.selected = if state.selected then selected_key(state.selected) else nil
	props.empty = if state.loading then ui.span("Searching…", "muted") else ui.span("No matching Roam results.", "muted")
	props.max = { lines = math.max(4, math.floor((state.cx.rows - 12) * 0.7)) }
	list.p = props
	return list
end

local function preview(state: State): Node
	local hit = state.resolved or selected_hit(state)
	if not hit then
		return ui.card({ ui.span("Preview", "strong") }, { ui.text({ ui.span("Select a result to preview it.", "muted") }) })
	end
	local body: { Node } = {
		ui.kv({
			{ { ui.span("Graph", "muted"), ui.span(hit.graph) } },
			{ { ui.span("Page", "muted"), ui.span(hit.title) } },
			{ { ui.span("Source", "muted"), ui.span(hit.kind .. " · " .. hit.uid, "mono") } },
		}),
	}
	if hit.kind == "block" and hit.text ~= "" then
		table.insert(body, ui.code(hit.text, nil))
	end
	local copy_button = ui.button("Copy", {
		icon = "copy",
		variant = "primary",
		busy = state.loading,
		actions = { click = "copy" },
	})
	table.insert(body, ui.row({ copy_button }))
	return ui.card({ ui.span(if state.loading then "Resolving…" else "Preview", "strong") }, body)
end

local function dock(state: State): Node
	local line: { Span | string } = {
		ui.span(if state.kind == "block" then "Blocks" else "Pages", "strong"),
		ui.span("  " .. state.project, "muted path"),
	}
	local children: { Node } = { ui.text(line) }
	if state.problem then
		table.insert(children, ui.text({ ui.span(state.problem, "error") }))
	end
	if state.problem_detail then
		table.insert(children, ui.text({ ui.span(state.problem_detail, "muted") }))
	end
	table.insert(children, ui.text({ ui.span("Type to search · click a result · Copy pastes without sending", "dim") }))
	return ui.col(children)
end

tern.block.define("picker", {
	init = function(cx: BlockCx, args: { string }, _saved: any): State
		local kind = if args[2] == "page" then "page" else "block"
		local state: State = {
			cx = cx,
			project = args[1] or "",
			kind = kind,
			query = "",
			caret = 0,
			hits = {},
			selected = nil,
			resolved = nil,
			loading = false,
			problem = nil,
			problem_detail = nil,
			request = 0,
			timer = nil,
			closed = false,
		}
		tern.timer(0, function()
			if not state.closed then
				cx:frame({ { "focus", "main.query" } })
			end
		end)
		return state
	end,

	title = function(state: State): string?
		return if state.kind == "block" then "Roam Blocks" else "Roam Pages"
	end,

	view = function(state: State, _cx: BlockCx): BlockView
		local field = ui.el("input", {
			key = "query",
			value = state.query,
			caret = state.caret,
			placeholder = if state.kind == "block" then "Search Roam blocks…" else "Search Roam pages…",
			aria = if state.kind == "block" then "Search Roam blocks" else "Search Roam pages",
			actions = { submit = "copy" },
		})
		return {
			main = ui.col({ field, result_list(state), preview(state) }),
			dock = dock(state),
		}
	end,

	event = function(state: State, ev: UiEvent, _cx: BlockCx)
		if ev.ev == "change" and ev.id and string.match(ev.id, "query$") then
			if type(ev.value) == "string" then
				state.query = ev.value
				state.caret = ev.caret or #state.query
				schedule_search(state)
			end
			return
		end
		if ev.ev == "select" or ev.ev == "activate" then
			if type(ev.item) ~= "string" then
				return
			end
			local index = index_from_item(ev.item)
			if not index or not state.hits[index] then
				return
			end
			state.selected = index
			state.resolved = nil
			if ev.ev == "activate" then
				copy_selected(state)
			else
				resolve_selected(state, false)
			end
			return
		end
		if ev.ev == "action" and ev.act == "copy" then
			copy_selected(state)
		elseif ev.ev == "submit" then
			copy_selected(state)
		end
	end,

	key = function(state: State, key: Key, cx: BlockCx): boolean?
		if key.name == "escape" then
			state.closed = true
			if state.timer then
				state.timer:cancel()
				state.timer = nil
			end
			cx:exit(0)
			return true
		end
		return false
	end,

	unmount = function(state: State, _cx: BlockCx)
		state.closed = true
		if state.timer then
			state.timer:cancel()
			state.timer = nil
		end
	end,

	save = function(state: State): any
		return { project = state.project, kind = state.kind }
	end,
})
