using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text;
using BepInEx;
using Newtonsoft.Json;
using UnityEngine;

namespace CoplayMonthBridge
{
    // A read-only observer. It never changes game state, text, save data, or input.
    // It polls the same UnityEngine.UI.Text objects that the game draws on screen.
    [BepInPlugin("local.coplay.monthbridge", "Coplay Month Bridge", "0.1.0")]
    public class Plugin : BaseUnityPlugin
    {
        private static readonly UTF8Encoding Utf8NoBom = new UTF8Encoding(false);
        private static string EventFile
        {
            get
            {
                try
                {
                    string folder = Path.GetDirectoryName(typeof(Plugin).Assembly.Location);
                    return File.ReadAllText(Path.Combine(folder, "coplay-event-path.txt")).Trim();
                }
                catch
                {
                    return null;
                }
            }
        }

        private string _pendingKey = "";
        private string _pendingText = "";
        private string _pendingSpeaker = null;
        private float _pendingSince;
        private string _lastEmittedKey = "";
        private float _emptySince = -1f;

        private string _pendingChoiceKey = "";
        private readonly List<string> _pendingChoices = new List<string>();
        private float _pendingChoiceSince;
        private string _lastChoiceKey = "";

        private bool _writeErrorLogged;
        private static readonly FieldInfo PopupTextsField = typeof(Popup).GetField(
            "Seltext", BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);

        private void Awake()
        {
            Logger.LogInfo("Coplay Month Bridge loaded; watching dialogue and choices");
        }

        private void Update()
        {
            try
            {
                Dialog dialog = MonoSingleton<Dialog>.Instance;
                if (dialog == null || !dialog.isActiveAndEnabled)
                {
                    ResetDialogue();
                    ResetChoices();
                    return;
                }

                WatchDialogue(dialog);
                WatchChoices(dialog);
            }
            catch (Exception error)
            {
                if (!_writeErrorLogged)
                {
                    _writeErrorLogged = true;
                    Logger.LogWarning("Coplay observer error: " + error.Message);
                }
            }
        }

        private void WatchDialogue(Dialog dialog)
        {
            string raw = dialog.Content == null ? "" : dialog.Content.text;
            string speaker = Clean(dialog.Nickname == null ? "" : dialog.Nickname.text);
            bool nameVisible = dialog.NicknameBg != null && dialog.NicknameBg.activeInHierarchy;
            if (!nameVisible) speaker = "";
            string text = Clean(raw);

            if (text.Length == 0)
            {
                _pendingKey = "";
                if (_emptySince < 0f) _emptySince = Time.unscaledTime;
                if (Time.unscaledTime - _emptySince > 0.6f) _lastEmittedKey = "";
                return;
            }
            _emptySince = -1f;

            string key = speaker + "\u0001" + text;
            if (key == _lastEmittedKey)
            {
                _pendingKey = "";
                return;
            }
            if (key != _pendingKey)
            {
                _pendingKey = key;
                _pendingText = text;
                _pendingSpeaker = speaker.Length == 0 ? null : speaker;
                _pendingSince = Time.unscaledTime;
                return;
            }
            if (Time.unscaledTime - _pendingSince < 0.28f) return;

            string kind = _pendingSpeaker == null ? "narration" : "dialogue";
            WriteEvent(kind, _pendingSpeaker, _pendingText);
            _lastEmittedKey = key;
            _pendingKey = "";
        }

        private void WatchChoices(Dialog dialog)
        {
            var labels = new List<string>();
            Popup popup = dialog.Pop;
            UnityEngine.UI.Text[] popupTexts = popup != null && PopupTextsField != null
                ? PopupTextsField.GetValue(popup) as UnityEngine.UI.Text[]
                : null;
            if (popupTexts != null)
            {
                for (int i = 0; i < popupTexts.Length; i++)
                {
                    UnityEngine.UI.Text label = popupTexts[i];
                    if (label == null || !label.gameObject.activeInHierarchy) continue;
                    string text = Clean(label.text);
                    if (text.Length > 0) labels.Add(text);
                }
            }

            if (labels.Count == 0)
            {
                _pendingChoiceKey = "";
                _lastChoiceKey = "";
                return;
            }

            string key = string.Join("\u0001", labels.ToArray());
            if (key == _lastChoiceKey)
            {
                _pendingChoiceKey = "";
                return;
            }
            if (key != _pendingChoiceKey)
            {
                _pendingChoiceKey = key;
                _pendingChoices.Clear();
                _pendingChoices.AddRange(labels);
                _pendingChoiceSince = Time.unscaledTime;
                return;
            }
            if (Time.unscaledTime - _pendingChoiceSince < 0.18f) return;

            var events = new List<Dictionary<string, object>>();
            foreach (string label in _pendingChoices)
            {
                events.Add(new Dictionary<string, object>
                {
                    { "kind", "choice" },
                    { "text", label },
                });
            }
            Write(events);
            _lastChoiceKey = key;
            _pendingChoiceKey = "";
        }

        private void WriteEvent(string kind, string speaker, string text)
        {
            var item = new Dictionary<string, object>
            {
                { "kind", kind },
                { "speaker", speaker },
                { "text", text },
            };
            var events = new List<Dictionary<string, object>> { item };
            Write(events);
        }

        private void Write(List<Dictionary<string, object>> events)
        {
            try
            {
                string eventFile = EventFile;
                if (string.IsNullOrEmpty(eventFile)) return;
                var record = new Dictionary<string, object>
                {
                    { "v", 1 },
                    { "source", "unity" },
                    { "events", events },
                };
                Directory.CreateDirectory(Path.GetDirectoryName(eventFile));
                File.AppendAllText(eventFile, JsonConvert.SerializeObject(record) + "\n", Utf8NoBom);
            }
            catch (Exception error)
            {
                if (!_writeErrorLogged)
                {
                    _writeErrorLogged = true;
                    Logger.LogWarning("Coplay could not write event file: " + error.Message);
                }
            }
        }

        private static string Clean(string value)
        {
            if (string.IsNullOrEmpty(value)) return "";
            return System.Text.RegularExpressions.Regex
                .Replace(value, "<[^>]+>", "")
                .Replace("\r\n", "\n")
                .Replace('\r', '\n')
                .Trim();
        }

        private void ResetDialogue()
        {
            _pendingKey = "";
            _lastEmittedKey = "";
            _emptySince = -1f;
        }

        private void ResetChoices()
        {
            _pendingChoiceKey = "";
            _lastChoiceKey = "";
        }
    }
}
