// Coplay Aru Fork · read-only RPG Maker MV observer.
// Generated/installed by the project; safe to remove together with the
// matching <script> tag in www/index.html.
(function () {
    'use strict';
    if (window.__coplayRpgMakerBridgeInstalled) return;
    window.__coplayRpgMakerBridgeInstalled = true;

    var EVENT_FILE = '__COPLAY_EVENT_FILE__';
    var fs = null;
    try { fs = require('fs'); } catch (error) {}
    if (!fs) {
        try { fs = window.nw.require('fs'); } catch (error) {}
    }
    if (!fs) return;

    var emittedTextKeys = {};
    var replayTail = [];

    function dedupeKey(value) {
        return String(value === null || typeof value === 'undefined' ? '' : value).replace(/\s+/g, '');
    }

    function send(events) {
        if (!events || !events.length) return;
        try {
            fs.appendFileSync(EVENT_FILE, JSON.stringify({
                v: 1,
                source: 'rpgmaker',
                events: events
            }) + '\n', 'utf8');
            for (var i = 0; i < events.length; i++) {
                var key = dedupeKey(events[i] && events[i].text);
                if (key) emittedTextKeys[key] = true;
            }
        } catch (error) {
            // Never interrupt the game if the observation file is unavailable.
        }
    }

    function plainText(raw) {
        if (raw === null || typeof raw === 'undefined') return '';
        var value = String(raw);
        var VN = window.VN_MessageUI;
        try {
            if (VN && typeof VN.convertPlain === 'function') {
                value = VN.cleanText(VN.convertPlain(value));
            }
        } catch (error) {}
        return value
            .replace(/<WordWrap>/gi, '')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/\r\n?/g, '\n')
            .trim();
    }

    function sourceText(msg) {
        var raw = '';
        try {
            if (typeof msg.ssSourceText === 'function') raw = msg.ssSourceText();
        } catch (error) {}
        if (raw === null || typeof raw === 'undefined' || raw === '') {
            try { raw = msg.allText(); } catch (error) { raw = ''; }
        }
        return String(raw || '');
    }

    var NAME_CODE = /\\n[a-z]{0,2}<([^>]*)>/i;
    var NAME_CODE_ALL = /\\n[a-z]{0,2}<[^>]*>/gi;

    function cleanMessages(msg) {
        var raw = sourceText(msg);
        var name = null;
        if (msg && typeof msg._ssSpeakerRaw === 'string' && msg._ssSpeakerRaw.trim()) {
            name = plainText(msg._ssSpeakerRaw) || null;
        }
        var match = NAME_CODE.exec(raw);
        if (!name && match) name = plainText(match[1]) || null;
        raw = raw.replace(NAME_CODE_ALL, '');
        var text = plainText(raw);
        return { name: name, text: text };
    }

    function readChoices(msg) {
        var raw = null;
        try { raw = msg._ssChoicesRaw; } catch (error) {}
        if (!Array.isArray(raw)) {
            try { raw = typeof msg.choices === 'function' ? msg.choices() : []; } catch (error) { raw = []; }
        }
        if (!Array.isArray(raw)) return [];
        var out = [];
        for (var i = 0; i < raw.length; i++) {
            var text = plainText(raw[i]);
            if (text) out.push(text);
        }
        return out;
    }

    function isReadSkip() {
        try {
            var VN = window.VN_MessageUI;
            return !!(VN && typeof VN.isSkipForcing === 'function' && VN.isSkipForcing());
        } catch (error) {
            return false;
        }
    }

    function rememberReplayLine(speaker, text) {
        var line = speaker ? speaker + '：' + text : text;
        replayTail.push(line);
        if (replayTail.length > 6) replayTail.shift();
        while (replayTail.length > 1) {
            var total = 0;
            for (var i = 0; i < replayTail.length; i++) total += replayTail[i].length + 1;
            if (total <= 600) break;
            replayTail.shift();
        }
    }

    function flushReplayAnchor() {
        if (!replayTail.length) return;
        var lines = replayTail.slice();
        replayTail = [];
        send([{
            kind: 'event',
            tag: 'replay_anchor',
            priority: 'minor',
            text: '【读档定位｜已读回看，不是新剧情】\n' + lines.join('\n')
        }]);
    }

    function logMessage(win) {
        var msg = window.$gameMessage;
        if (!msg) return;
        var parsed = cleanMessages(msg);
        if (!parsed.text) return;
        if (isReadSkip()) {
            rememberReplayLine(parsed.name, parsed.text);
            return;
        }
        flushReplayAnchor();
        send([{
            kind: parsed.name ? 'dialogue' : 'narration',
            speaker: parsed.name,
            text: parsed.text
        }]);
    }

    function logChoices() {
        var msg = window.$gameMessage;
        if (!msg) return;
        var labels = readChoices(msg);
        if (!labels.length) return;
        var events = [];
        for (var i = 0; i < labels.length; i++) {
            events.push({ kind: 'choice', text: labels[i] });
        }
        flushReplayAnchor();
        send(events);
    }

    // ------------------------------------------------------------------
    // RPG Maker draws almost every UI text onto a window's contents Bitmap.
    // Capture the text the engine is actually drawing, then include only the
    // bitmaps of windows that are currently visible in the active scene.
    // This catches help windows, menu lists, item/skill descriptions, map
    // prompts, book windows and other non-message text without OCR or reading
    // hidden data tables.
    // ------------------------------------------------------------------
    var drawCallDepth = 0;

    function rememberBitmapText(bitmap, text, x, y) {
        if (!bitmap || text === null || typeof text === 'undefined') return;
        var raw = String(text);
        if (!raw) return;
        var list = bitmap.__coplayDrawnTexts;
        if (!list) {
            list = [];
            bitmap.__coplayDrawnTexts = list;
        }
        var px = Number(x) || 0;
        var py = Number(y) || 0;
        for (var i = 0; i < list.length; i++) {
            if (list[i].text === raw && list[i].x === px && list[i].y === py) return;
        }
        list.push({ text: raw, x: px, y: py });
        if (list.length > 200) list.splice(0, list.length - 200);
    }

    var originalBitmapClearRect = Bitmap.prototype.clearRect;
    Bitmap.prototype.clearRect = function (x, y, width, height) {
        var result = originalBitmapClearRect.apply(this, arguments);
        try {
            var list = this.__coplayDrawnTexts;
            if (list && list.length) {
                if (x <= 0 && y <= 0 && x + width >= this.width && y + height >= this.height) {
                    this.__coplayDrawnTexts = [];
                } else {
                    var kept = [];
                    for (var i = 0; i < list.length; i++) {
                        var item = list[i];
                        if (item.x >= x && item.x < x + width && item.y >= y && item.y < y + height) continue;
                        kept.push(item);
                    }
                    this.__coplayDrawnTexts = kept;
                }
            }
        } catch (error) {}
        return result;
    };

    var originalDrawText = Window_Base.prototype.drawText;
    Window_Base.prototype.drawText = function (text, x, y) {
        drawCallDepth++;
        var result;
        try {
            result = originalDrawText.apply(this, arguments);
        } finally {
            drawCallDepth--;
        }
        if (drawCallDepth === 0) rememberBitmapText(this.contents, text, x, y);
        return result;
    };

    var originalDrawTextEx = Window_Base.prototype.drawTextEx;
    Window_Base.prototype.drawTextEx = function (text, x, y) {
        drawCallDepth++;
        var result;
        try {
            result = originalDrawTextEx.apply(this, arguments);
        } finally {
            drawCallDepth--;
        }
        if (drawCallDepth === 0) rememberBitmapText(this.contents, text, x, y);
        return result;
    };

    var originalBitmapDrawText = Bitmap.prototype.drawText;
    Bitmap.prototype.drawText = function (text, x, y) {
        var result = originalBitmapDrawText.apply(this, arguments);
        if (drawCallDepth === 0) rememberBitmapText(this, text, x, y);
        return result;
    };

    function cleanVisibleText(win, raw) {
        var value = String(raw === null || typeof raw === 'undefined' ? '' : raw);
        try {
            if (win && typeof win.convertEscapeCharacters === 'function') {
                value = win.convertEscapeCharacters(value);
            }
        } catch (error) {}
        value = value.replace(/\x1b(?:[A-Za-z]+(?:\[[^\]]*\])?|[\s\S])/g, '');
        value = value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
        return plainText(value).replace(/<[^>]+>/g, '');
    }

    function windowIsVisible(win) {
        if (!win || !win.contents) return false;
        if (typeof win.width !== 'number' || typeof win.height !== 'number') return false;
        if (win.width <= 0 || win.height <= 0) return false;
        if (typeof win.openness === 'number' && win.openness <= 0) return false;
        if (typeof win.opacity === 'number' && win.opacity <= 0) return false;
        if (typeof win.contentsOpacity === 'number' && win.contentsOpacity <= 0) return false;
        for (var node = win; node; node = node.parent) {
            if (node.visible === false) return false;
            if (typeof node.alpha === 'number' && node.alpha <= 0.01) return false;
        }
        var x = 0;
        var y = 0;
        for (var n = win; n; n = n.parent) {
            x += Number(n.x) || 0;
            y += Number(n.y) || 0;
        }
        var width = (window.Graphics && Graphics.width) || 816;
        var height = (window.Graphics && Graphics.height) || 624;
        return x < width && y < height && x + win.width > 0 && y + win.height > 0;
    }

    function isAlreadyLoggedWindow(win) {
        try {
            if (typeof Window_Message !== 'undefined' && win instanceof Window_Message) return true;
            if (typeof Window_ChoiceList !== 'undefined' && win instanceof Window_ChoiceList) return true;
        } catch (error) {}
        return false;
    }

    var lastVisibleKeys = {};

    function scanVisibleText() {
        var scene = window.SceneManager && SceneManager._scene;
        var layer = scene && scene._windowLayer;
        if (!layer || !layer.children) {
            lastVisibleKeys = {};
            return;
        }

        var current = {};
        var newEvents = [];
        for (var wi = 0; wi < layer.children.length; wi++) {
            var win = layer.children[wi];
            if (!win || !win._isWindow) continue;
            if (isAlreadyLoggedWindow(win)) continue;
            try {
                if (!windowIsVisible(win)) continue;
            } catch (error) {
                continue;
            }
            var bitmap = win.contents;
            var list = bitmap && bitmap.__coplayDrawnTexts;
            if (!list || !list.length) continue;
            var ordered = list.slice().sort(function (a, b) {
                return (a.y - b.y) || (a.x - b.x);
            });
            for (var i = 0; i < ordered.length && newEvents.length < 180; i++) {
                var value = cleanVisibleText(win, ordered[i].text);
                var key = dedupeKey(value);
                if (!key || current[key]) continue;
                current[key] = true;
                if (!lastVisibleKeys[key] && !emittedTextKeys[key]) {
                    newEvents.push({
                        kind: 'event',
                        tag: 'visible_text',
                        priority: 'normal',
                        text: value
                    });
                }
            }
        }
        lastVisibleKeys = current;
        if (newEvents.length) send(newEvents);
    }

    window.setInterval(function () {
        try { scanVisibleText(); } catch (error) {}
    }, 300);

    var originalStartMessage = Window_Message.prototype.startMessage;
    Window_Message.prototype.startMessage = function () {
        var result = originalStartMessage.apply(this, arguments);
        try { logMessage(this); } catch (error) {}
        return result;
    };

    var originalChoiceStart = Window_ChoiceList.prototype.start;
    Window_ChoiceList.prototype.start = function () {
        var result = originalChoiceStart.apply(this, arguments);
        try { logChoices(); } catch (error) {}
        return result;
    };

    var originalOnChoice = Game_Message.prototype.onChoice;
    Game_Message.prototype.onChoice = function (index) {
        var result = originalOnChoice.apply(this, arguments);
        try {
            var labels = readChoices(this);
            if (labels.length > Number(index)) {
                flushReplayAnchor();
                send([{ kind: 'selected', text: labels[Number(index)] }]);
            }
        } catch (error) {}
        return result;
    };
})();
