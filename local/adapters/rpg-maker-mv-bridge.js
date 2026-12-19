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

    function send(events) {
        if (!events || !events.length) return;
        try {
            fs.appendFileSync(EVENT_FILE, JSON.stringify({
                v: 1,
                source: 'rpgmaker',
                events: events
            }) + '\n', 'utf8');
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

    function logMessage(win) {
        var msg = window.$gameMessage;
        if (!msg) return;
        var parsed = cleanMessages(msg);
        if (!parsed.text) return;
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
        send(events);
    }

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
                send([{ kind: 'selected', text: labels[Number(index)] }]);
            }
        } catch (error) {}
        return result;
    };
})();
