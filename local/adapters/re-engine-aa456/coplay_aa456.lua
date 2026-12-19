-- Coplay Aru Fork · read-only bridge for Apollo Justice: Ace Attorney Trilogy (GS4 / 逆裁4).
-- Loaded by REFramework (https://github.com/praydog/REFramework) from reframework/autorun.
-- Reads text that the game is already displaying; it does not press buttons,
-- edit saves, translate, or alter game data.

local EVENT_FILE = "coplay_aa456_events.jsonl"

local function note(message)
    pcall(function() log.info("[COPLAYAA456] " .. tostring(message)) end)
end

local function json_escape(value)
    local text = tostring(value or "")
    text = text:gsub("\\", "\\\\")
    text = text:gsub('"', '\\"')
    text = text:gsub("\r", "\\r")
    text = text:gsub("\n", "\\n")
    text = text:gsub("\t", "\\t")
    text = text:gsub("[%c]", function(char)
        return string.format("\\u%04x", string.byte(char))
    end)
    return '"' .. text .. '"'
end

local function emit(kind, text, speaker)
    local event
    if kind == "dialogue" then
        event = '{"kind":"dialogue","speaker":' .. json_escape(speaker) .. ',"text":' .. json_escape(text) .. '}'
    else
        event = '{"kind":"narration","text":' .. json_escape(text) .. '}'
    end
    local line = '{"v":1,"source":"reengine","events":[' .. event .. ']}\n'
    local ok, handle = pcall(io.open, EVENT_FILE, "a")
    if ok and handle then
        pcall(function() handle:write(line); handle:close() end)
    end
end

local function safe(fn)
    local ok, value = pcall(fn)
    if ok then return value end
    return nil
end

local window_type = sdk.find_type_definition("app.gs4.MessageWindowGUI")
local text_type = sdk.find_type_definition("app.gs4.MsgWndTextGS4")
local current_window = nil
local last_text = nil

local function speaker_name(owner)
    if not owner or not window_type then return nil end
    local array = safe(function()
        return window_type:get_field("NameTbl"):get_data(nil)
    end)
    if not array then return nil end
    local id = safe(function() return owner:call("getNameId") end)
    if type(id) ~= "number" or id < 0 then return nil end
    local item = safe(function() return array:get_element(id) end)
    if not item then return nil end
    local value = safe(function() return item:call("ToString") end)
    if value == nil then return nil end
    value = tostring(value)
    -- NameTbl[0..3] are placeholders such as 名前なし（男） / 名前？？？（女）.
    if value == "" or value:find("名前なし", 1, true) or value:find("名前？？？", 1, true) then
        return nil
    end
    return value
end

if window_type then
    local original_set_name = window_type:get_method("setName")
    if original_set_name then
        sdk.hook(original_set_name,
            function(args)
                current_window = sdk.to_managed_object(args[2])
            end,
            function(retval)
                return retval
            end)
    end
end

local pending_owner = nil
if text_type then
    local original_update = text_type:get_method("updateText")
    if original_update then
        sdk.hook(original_update,
            function(args)
                pending_owner = sdk.to_managed_object(args[2])
            end,
            function(retval)
                local owner = pending_owner
                if not owner then return retval end
                local text = safe(function() return owner:get_field("nowTextStr") end)
                text = text and tostring(text) or ""
                if text ~= "" and text ~= last_text then
                    last_text = text
                    local speaker = speaker_name(current_window)
                    if speaker then
                        emit("dialogue", text, speaker)
                    else
                        emit("narration", text)
                    end
                end
                return retval
            end)
    end
end

note("bridge loaded (GS4)")
