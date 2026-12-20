--!strict
-- The window half resolves the focused pane's canonical project root before
-- opening the picker. Keeping the root in the block arguments means every
-- subsequent helper call runs with the same project access policy.

local BLOCK = "roam-picker.picker"
local GIT_TIMEOUT_MS = 5 * 1000

local function focused_cwd(cx: WindowCx): string?
	local pane_id = cx.session:focused()
	if not pane_id then
		return nil
	end
	local pane = cx.session:pane(pane_id)
	if not pane or not pane.cwd or pane.cwd == "" then
		return nil
	end
	return pane.cwd
end

local function open_picker(kind: string, cx: WindowCx)
	local cwd = focused_cwd(cx)
	if not cwd then
		cx:toast("error", "Roam picker needs a project pane", "Focus a shell inside the project you want to search.")
		return
	end

	local started, err = pcall(function()
		-- argv is deliberately an array: a project path is never interpolated
		-- into a shell command. Git gives the picker the canonical repository
		-- root even when the focused shell is in a nested directory.
		tern.process.run(
			{ "git", "rev-parse", "--path-format=absolute", "--show-toplevel" },
			{ cwd = cwd, timeout_ms = GIT_TIMEOUT_MS, env = { LC_ALL = "C" } },
			function(result: ProcessResult, callback_cx: WindowCx?)
				if not callback_cx then
					return
				end
				if result.timed_out or result.status ~= 0 then
					local detail = string.gsub(result.stderr or "", "[%s\r\n]+", " ")
					if #detail > 180 then
						detail = string.sub(detail, 1, 177) .. "..."
					end
					local message = if detail ~= "" then detail else "Focus a shell inside a Git project."
					callback_cx:toast(
						"error",
						"Could not find the project root",
						message
					)
					return
				end

				local root = string.gsub(result.stdout, "^%s+", "")
				root = string.gsub(root, "%s+$", "")
				if root == "" or string.find(root, "[\r\n]", 1, false) then
					callback_cx:toast("error", "Could not find the project root", "Git returned an invalid path.")
					return
				end
				local pane = callback_cx:new_block(BLOCK, { root, kind }, "beside")
				if not pane then
					callback_cx:toast("error", "Roam picker is not loaded", "Install this plugin on the host running the project pane.")
				end
			end
		)
	end)
	if not started then
		cx:toast("error", "Could not find the project root", tostring(err))
	end
end

tern.command({
	id = "open-block",
	title = "Pick Roam block",
	icon = "search",
	keys = { "alt+shift+cmd+r" },
	run = function(cx: WindowCx)
		open_picker("block", cx)
	end,
})

tern.command({
	id = "open-page",
	title = "Pick Roam page",
	icon = "search",
	keys = { "alt+shift+cmd+p" },
	run = function(cx: WindowCx)
		open_picker("page", cx)
	end,
})

tern.bind("alt+shift+cmd+r", "plugin.roam-picker.open-block")
tern.bind("alt+shift+cmd+p", "plugin.roam-picker.open-page")
