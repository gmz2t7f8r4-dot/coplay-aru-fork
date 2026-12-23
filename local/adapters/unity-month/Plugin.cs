using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text;
using BepInEx;
using Newtonsoft.Json;
using Steamworks;
using UnityEngine;

namespace CoplayMonthBridge
{
    // A read-only observer. It never changes game state, text, save data, or input.
    // It polls the same displayed text objects that the game draws on screen.
    [BepInPlugin("local.coplay.monthbridge", "Coplay Month Bridge", "0.1.0")]
    public class Plugin : BaseUnityPlugin
    {
        private const string GameName = "月华辉映之刻";
        private const string GameId = "unity-month";
        private const float VisibleScanInterval = 0.3f;
        private const float AchievementPollInterval = 5f;
        private const int MaxVisibleTexts = 180;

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

        // Only text that is actually being displayed right now may enter this
        // snapshot. Hidden pages, closed books, inactive menus and full data
        // tables stay out.
        private readonly HashSet<string> _lastVisibleKeys = new HashSet<string>();
        // Exact text already delivered as a dialogue, choice or earlier visible
        // text event. Used only to stop the screen scanner duplicating it.
        private readonly HashSet<string> _emittedTextKeys = new HashSet<string>();
        private float _nextVisibleScanAt;
        private float _nextAchievementPollAt;
        private bool _achievementBaselineReady;
        private readonly HashSet<string> _unlockedAchievementIds = new HashSet<string>();
        private readonly List<string> _replayTail = new List<string>();
        private string _lastReplayKey = "";

        private bool _writeErrorLogged;
        private static readonly FieldInfo PopupTextsField = typeof(Popup).GetField(
            "Seltext", BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);

        private void Awake()
        {
            Logger.LogInfo("Coplay Month Bridge loaded; watching dialogue, visible text and achievements");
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
                }
                else
                {
                    WatchDialogue(dialog);
                    WatchChoices(dialog);
                }
                WatchAchievements();
                WatchVisibleText();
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
            if (IsSkippingReadDialogue(dialog))
            {
                // Quick-skip is passing this already-read line. Keep only a
                // short tail for a re-anchor when skip stops; do not send it
                // as a new story event and do not let the visible-text scanner
                // pick the same text up either.
                _pendingKey = "";
                _lastEmittedKey = key;
                if (key != _lastReplayKey)
                {
                    _lastReplayKey = key;
                    RememberReplayLine(speaker, text);
                }
                return;
            }
            _lastReplayKey = "";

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
            FlushReplayAnchor();
            WriteEvent(kind, _pendingSpeaker, _pendingText);
            _lastEmittedKey = key;
            _pendingKey = "";
        }

        private static bool IsSkippingReadDialogue(Dialog dialog)
        {
            try
            {
                if (dialog == null || dialog.GameSpeed != Dialog.EGameSpeed.Skip) return false;
                if (dialog.Pro == null || DataManager.Global == null) return false;
                return DataManager.Global.IsRead(dialog.Pro.Id);
            }
            catch
            {
                return false;
            }
        }

        private void RememberReplayLine(string speaker, string text)
        {
            string line = string.IsNullOrEmpty(speaker) ? text : speaker + "：" + text;
            _replayTail.Add(line);
            while (_replayTail.Count > 6) _replayTail.RemoveAt(0);
            while (_replayTail.Count > 1)
            {
                int total = 0;
                for (int i = 0; i < _replayTail.Count; i++) total += _replayTail[i].Length + 1;
                if (total <= 600) break;
                _replayTail.RemoveAt(0);
            }
            // These lines are deliberately not new story content. Keep them
            // out of the visible-text scanner as well.
            string key = TextKey(text);
            if (key.Length > 0) _emittedTextKeys.Add(key);
            string speakerKey = TextKey(speaker);
            if (speakerKey.Length > 0) _emittedTextKeys.Add(speakerKey);
        }

        private void FlushReplayAnchor()
        {
            if (_replayTail.Count == 0) return;
            string text = "【读档定位｜已读回看，不是新剧情】\n" + string.Join("\n", _replayTail.ToArray());
            _replayTail.Clear();
            Write(new List<Dictionary<string, object>>
            {
                new Dictionary<string, object>
                {
                    { "kind", "event" },
                    { "tag", "replay_anchor" },
                    { "priority", "minor" },
                    { "text", text },
                },
            });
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
            FlushReplayAnchor();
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
                for (int i = 0; i < events.Count; i++)
                {
                    object textValue;
                    if (!events[i].TryGetValue("text", out textValue)) continue;
                    string value = textValue as string;
                    if (value == null) continue;
                    string key = TextKey(value);
                    if (key.Length > 0) _emittedTextKeys.Add(key);
                }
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
            _lastReplayKey = "";
            _emptySince = -1f;
        }

        private void ResetChoices()
        {
            _pendingChoiceKey = "";
            _lastChoiceKey = "";
        }

        private void WatchVisibleText()
        {
            if (Time.unscaledTime < _nextVisibleScanAt) return;
            _nextVisibleScanAt = Time.unscaledTime + VisibleScanInterval;
            // A new dialogue line or option set is already waiting to be sent
            // with its proper kind/speaker. Let that happen first so the same
            // text is not mislabelled as a plain visible-text event.
            if (_pendingKey.Length != 0 || _pendingChoiceKey.Length != 0) return;

            var values = new List<string>();
            var currentKeys = new HashSet<string>();
            UnityEngine.UI.Text[] uiTexts = UnityEngine.Object.FindObjectsOfType<UnityEngine.UI.Text>();
            for (int i = 0; i < uiTexts.Length && values.Count < MaxVisibleTexts; i++)
            {
                UnityEngine.UI.Text label = uiTexts[i];
                if (!IsTextShown(label)) continue;
                AddVisibleValue(label.text, currentKeys, values);
            }

            TMPro.TMP_Text[] tmpTexts = UnityEngine.Object.FindObjectsOfType<TMPro.TMP_Text>();
            for (int i = 0; i < tmpTexts.Length && values.Count < MaxVisibleTexts; i++)
            {
                TMPro.TMP_Text label = tmpTexts[i];
                if (!IsTextShown(label)) continue;
                AddVisibleValue(label.text, currentKeys, values);
            }

            List<string> newlyVisible = new List<string>();
            for (int i = 0; i < values.Count; i++)
            {
                string key = TextKey(values[i]);
                if (key.Length == 0) continue;
                if (_lastVisibleKeys.Contains(key)) continue;
                if (_emittedTextKeys.Contains(key)) continue;
                newlyVisible.Add(values[i]);
            }
            _lastVisibleKeys.Clear();
            foreach (string key in currentKeys) _lastVisibleKeys.Add(key);

            if (newlyVisible.Count == 0) return;
            var events = new List<Dictionary<string, object>>();
            for (int i = 0; i < newlyVisible.Count; i++)
            {
                events.Add(new Dictionary<string, object>
                {
                    { "kind", "event" },
                    { "tag", "visible_text" },
                    { "priority", "normal" },
                    { "text", newlyVisible[i] },
                });
            }
            Write(events);
        }

        private static void AddVisibleValue(string raw, HashSet<string> currentKeys, List<string> values)
        {
            string value = Clean(raw);
            if (value.Length == 0) return;
            string key = TextKey(value);
            if (key.Length == 0 || !currentKeys.Add(key)) return;
            values.Add(value);
        }

        private static bool IsTextShown(UnityEngine.UI.Graphic graphic)
        {
            if (graphic == null) return false;
            if (!graphic.enabled || !graphic.gameObject.activeInHierarchy) return false;
            if (graphic.color.a <= 0.01f) return false;
            if (graphic.canvasRenderer != null && graphic.canvasRenderer.cull) return false;
            Transform node = graphic.transform;
            while (node != null)
            {
                CanvasGroup group = node.GetComponent<CanvasGroup>();
                if (group != null)
                {
                    if (group.alpha <= 0.01f) return false;
                    if (group.ignoreParentGroups) break;
                }
                node = node.parent;
            }
            return true;
        }

        private static string TextKey(string value)
        {
            return System.Text.RegularExpressions.Regex.Replace(Clean(value), @"\s+", "");
        }

        private void WatchAchievements()
        {
            if (Time.unscaledTime < _nextAchievementPollAt) return;
            _nextAchievementPollAt = Time.unscaledTime + AchievementPollInterval;

            var state = new Dictionary<string, object>
            {
                { "game", GameName },
                { "game_id", GameId },
            };
            var events = new List<Dictionary<string, object>>();
            try
            {
                if (!SteamManager.Initialized)
                {
                    // No fake/empty achievement summary before Steam is ready.
                    return;
                }
                uint total = SteamUserStats.GetNumAchievements();
                if (total == 0)
                {
                    return;
                }

                var unlocked = new List<Dictionary<string, object>>();
                var currentIds = new HashSet<string>();
                var newUnlocks = new List<string>();
                for (uint i = 0; i < total; i++)
                {
                    string id = SteamUserStats.GetAchievementName(i);
                    if (string.IsNullOrEmpty(id)) continue;
                    bool achieved;
                    if (!SteamUserStats.GetAchievement(id, out achieved) || !achieved) continue;
                    currentIds.Add(id);

                    string name = SteamUserStats.GetAchievementDisplayAttribute(id, "name");
                    string description = SteamUserStats.GetAchievementDisplayAttribute(id, "desc");
                    name = Clean(name);
                    description = Clean(description);
                    if (name.Length == 0) name = id;
                    var item = new Dictionary<string, object> { { "name", name } };
                    if (description.Length > 0) item.Add("description", description);
                    unlocked.Add(item);

                    if (_achievementBaselineReady && !_unlockedAchievementIds.Contains(id))
                    {
                        newUnlocks.Add(description.Length > 0
                            ? "成就解锁：" + name + "——" + description
                            : "成就解锁：" + name);
                    }
                }

                state.Add("achievements", new Dictionary<string, object>
                {
                    { "unlocked_count", unlocked.Count },
                    { "total_count", unchecked((int)total) },
                    { "unlocked", unlocked },
                });

                for (int i = 0; i < newUnlocks.Count; i++)
                {
                    events.Add(new Dictionary<string, object>
                    {
                        { "kind", "event" },
                        { "tag", "achievement_unlocked" },
                        { "priority", "normal" },
                        { "text", newUnlocks[i] },
                    });
                }
                _unlockedAchievementIds.Clear();
                foreach (string id in currentIds) _unlockedAchievementIds.Add(id);
                _achievementBaselineReady = true;
            }
            catch (Exception error)
            {
                if (!_writeErrorLogged)
                {
                    _writeErrorLogged = true;
                    Logger.LogWarning("Coplay achievement observer error: " + error.Message);
                }
            }
            finally
            {
                // The state heartbeat still lets the engine know the current
                // game is live even if achievements are temporarily unready.
                events.Add(new Dictionary<string, object> { { "kind", "state" }, { "state", state } });
                Write(events);
            }
        }

    }
}
