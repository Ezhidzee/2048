function LeaderboardApp(apiUrl) {
  this.api = new ApiClient(apiUrl);
  this.playerNameKey = "arena2048.playerName";
  this.pendingResultKey = "arena2048.pendingResult";
  this.pendingResult = this.loadPendingResult();

  this.playerForm = document.querySelector("[data-player-form]");
  this.playerNameInput = document.querySelector("[data-player-name]");
  this.submitButton = document.querySelector("[data-submit-score]");
  this.feedbackNode = document.querySelector("[data-submit-feedback]");
  this.leaderboardList = document.querySelector("[data-leaderboard-list]");
  this.totalNode = document.querySelector("[data-leaderboard-total]");
  this.updatedNode = document.querySelector("[data-leaderboard-updated]");
  this.refreshButton = document.querySelector("[data-refresh-board]");
  this.scrollButton = document.querySelector("[data-scroll-board]");
  this.movesNode = document.querySelector("[data-session-moves]");
  this.tileNode = document.querySelector("[data-session-tile]");
  this.durationNode = document.querySelector("[data-session-duration]");
  this.statusNode = document.querySelector("[data-session-status]");

  this.bindEvents();
  this.restorePlayerName();
  this.restorePendingState();
  this.refreshLeaderboard();
  this.refreshTimer = window.setInterval(this.refreshLeaderboard.bind(this), 30000);
}

LeaderboardApp.prototype.bindEvents = function () {
  if (this.playerForm) {
    this.playerForm.addEventListener("submit", this.handleSubmit.bind(this));
  }

  if (this.playerNameInput) {
    this.playerNameInput.addEventListener("input", this.handleNameInput.bind(this));
    this.playerNameInput.addEventListener("keydown", this.stopKeyboardPropagation.bind(this));
    this.playerNameInput.addEventListener("keyup", this.stopKeyboardPropagation.bind(this));
    this.playerNameInput.addEventListener("keypress", this.stopKeyboardPropagation.bind(this));
  }

  if (this.refreshButton) {
    this.refreshButton.addEventListener("click", this.refreshLeaderboard.bind(this));
  }

  if (this.scrollButton) {
    this.scrollButton.addEventListener("click", function () {
      var board = document.getElementById("leaderboard");
      if (board) {
        board.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }

  document.addEventListener("game:state", this.handleGameState.bind(this));
};

LeaderboardApp.prototype.stopKeyboardPropagation = function (event) {
  event.stopPropagation();
};

LeaderboardApp.prototype.handleNameInput = function (event) {
  var value = event.target.value.trim();

  if (value) {
    window.localStorage.setItem(this.playerNameKey, value);
  } else {
    window.localStorage.removeItem(this.playerNameKey);
  }

  this.updateSubmitState();
};

LeaderboardApp.prototype.restorePlayerName = function () {
  var savedName = window.localStorage.getItem(this.playerNameKey);

  if (savedName && this.playerNameInput) {
    this.playerNameInput.value = savedName;
  }

  this.updateSubmitState();
};

LeaderboardApp.prototype.loadPendingResult = function () {
  try {
    var raw = window.localStorage.getItem(this.pendingResultKey);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
};

LeaderboardApp.prototype.savePendingResult = function () {
  if (this.pendingResult) {
    window.localStorage.setItem(this.pendingResultKey, JSON.stringify(this.pendingResult));
  } else {
    window.localStorage.removeItem(this.pendingResultKey);
  }
};

LeaderboardApp.prototype.restorePendingState = function () {
  if (this.pendingResult) {
    this.setFeedback("A finished run is ready to submit.", "neutral");
  }

  this.updateSubmitState();
};

LeaderboardApp.prototype.handleGameState = function (event) {
  var detail = event.detail || {};
  var statusText = "In run";

  if (detail.terminated) {
    statusText = detail.won ? "Victory banked" : "Board locked";
  } else if (detail.score === 0 && detail.moveCount === 0) {
    statusText = "Warm up";
  }

  this.updateSessionStats(detail.moveCount || 0, detail.maxTile || 2, detail.durationMs || 0, statusText);

  if (detail.terminated && detail.score > 0) {
    this.pendingResult = {
      score: detail.score,
      maxTile: detail.maxTile || 2,
      moves: detail.moveCount || 0,
      durationMs: detail.durationMs || 0
    };
    this.savePendingResult();
    this.setFeedback("Run finished. Save it to the global leaderboard.", "neutral");
  } else if (this.pendingResult) {
    this.setFeedback("A previous finished run is still ready to submit.", "neutral");
  } else {
    this.setFeedback("Finish a run to publish a score.", "neutral");
  }

  this.updateSubmitState();
};

LeaderboardApp.prototype.updateSessionStats = function (moves, maxTile, durationMs, statusText) {
  if (this.movesNode) {
    this.movesNode.textContent = String(moves);
  }

  if (this.tileNode) {
    this.tileNode.textContent = String(maxTile);
  }

  if (this.durationNode) {
    this.durationNode.textContent = this.formatDuration(durationMs);
  }

  if (this.statusNode) {
    this.statusNode.textContent = statusText;
  }
};

LeaderboardApp.prototype.updateSubmitState = function () {
  if (!this.submitButton) {
    return;
  }

  var hasValidName = this.playerNameInput && this.playerNameInput.value.trim().length >= 2;
  var hasResult = !!this.pendingResult;

  this.submitButton.disabled = !hasValidName || !hasResult;

  if (!hasResult) {
    this.submitButton.textContent = "Finish a run to submit";
  } else if (!hasValidName) {
    this.submitButton.textContent = "Add a nickname to submit";
  } else {
    this.submitButton.textContent = "Submit finished run";
  }
};

LeaderboardApp.prototype.handleSubmit = function (event) {
  var self = this;
  var playerName = this.playerNameInput ? this.playerNameInput.value.trim() : "";

  event.preventDefault();

  if (!this.pendingResult) {
    this.setFeedback("There is no finished run waiting to be submitted.", "error");
    this.updateSubmitState();
    return;
  }

  if (playerName.length < 2 || playerName.length > 20) {
    this.setFeedback("Nickname must be between 2 and 20 characters.", "error");
    this.updateSubmitState();
    return;
  }

  this.submitButton.disabled = true;
  this.submitButton.textContent = "Submitting...";

  this.api.submitScore({
    name: playerName,
    score: this.pendingResult.score,
    maxTile: this.pendingResult.maxTile,
    moves: this.pendingResult.moves,
    durationMs: this.pendingResult.durationMs
  }).then(function (payload) {
    if (payload.accepted) {
      self.pendingResult = null;
      self.savePendingResult();
      self.setFeedback("Score saved. Current rank: #" + payload.rank + ".", "success");
    } else {
      self.setFeedback("This run did not beat your saved best result.", "error");
    }

    self.refreshLeaderboard();
    self.updateSubmitState();
  }).catch(function (error) {
    self.setFeedback(error.message || "Unable to submit the score right now.", "error");
    self.updateSubmitState();
  });
};

LeaderboardApp.prototype.refreshLeaderboard = function () {
  var self = this;

  if (this.refreshButton) {
    this.refreshButton.disabled = true;
    this.refreshButton.textContent = "Loading...";
  }

  this.api.getLeaderboard(10).then(function (payload) {
    self.renderLeaderboard(payload.entries || []);

    if (self.totalNode) {
      self.totalNode.textContent = (payload.totalPlayers || 0) + " players tracked";
    }

    if (self.updatedNode) {
      self.updatedNode.textContent = payload.updatedAt ?
        "Updated " + self.formatTimestamp(payload.updatedAt) :
        "No submitted scores yet";
    }
  }).catch(function (error) {
    self.renderLeaderboard([]);

    if (self.updatedNode) {
      self.updatedNode.textContent = error.message || "Leaderboard is unavailable";
    }
  }).finally(function () {
    if (self.refreshButton) {
      self.refreshButton.disabled = false;
      self.refreshButton.textContent = "Refresh";
    }
  });
};

LeaderboardApp.prototype.renderLeaderboard = function (entries) {
  this.leaderboardList.innerHTML = "";

  if (!entries.length) {
    var emptyNode = document.createElement("li");
    emptyNode.className = "leaderboard-empty";
    emptyNode.textContent = "No scores yet. Be the first to post a run.";
    this.leaderboardList.appendChild(emptyNode);
    return;
  }

  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i];
    var item = document.createElement("li");
    item.className = "leaderboard-entry";

    var rank = document.createElement("span");
    rank.className = "entry-rank" + (entry.rank <= 3 ? " top-rank" : "");
    rank.textContent = "#" + entry.rank;

    var main = document.createElement("div");
    main.className = "entry-main";

    var name = document.createElement("span");
    name.className = "entry-name";
    name.textContent = entry.name;

    var meta = document.createElement("div");
    meta.className = "entry-meta";
    meta.appendChild(this.buildMetaChip("Tile " + entry.maxTile));
    meta.appendChild(this.buildMetaChip(entry.moves + " moves"));
    meta.appendChild(this.buildMetaChip(this.formatDuration(entry.durationMs)));

    main.appendChild(name);
    main.appendChild(meta);

    var score = document.createElement("strong");
    score.className = "entry-score";
    score.textContent = this.formatNumber(entry.score);

    item.appendChild(rank);
    item.appendChild(main);
    item.appendChild(score);
    this.leaderboardList.appendChild(item);
  }
};

LeaderboardApp.prototype.buildMetaChip = function (text) {
  var chip = document.createElement("span");
  chip.textContent = text;
  return chip;
};

LeaderboardApp.prototype.setFeedback = function (message, tone) {
  if (!this.feedbackNode) {
    return;
  }

  this.feedbackNode.textContent = message;
  this.feedbackNode.classList.remove("is-success");
  this.feedbackNode.classList.remove("is-error");

  if (tone === "success") {
    this.feedbackNode.classList.add("is-success");
  } else if (tone === "error") {
    this.feedbackNode.classList.add("is-error");
  }
};

LeaderboardApp.prototype.formatDuration = function (durationMs) {
  var totalSeconds = Math.max(0, Math.floor(durationMs / 1000));
  var minutes = Math.floor(totalSeconds / 60);
  var seconds = totalSeconds % 60;

  if (minutes >= 60) {
    var hours = Math.floor(minutes / 60);
    var remainingMinutes = minutes % 60;
    return hours + "h " + String(remainingMinutes).padStart(2, "0") + "m";
  }

  if (minutes > 0) {
    return minutes + "m " + String(seconds).padStart(2, "0") + "s";
  }

  return seconds + "s";
};

LeaderboardApp.prototype.formatTimestamp = function (isoString) {
  var date = new Date(isoString);

  if (isNaN(date.getTime())) {
    return "recently";
  }

  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
};

LeaderboardApp.prototype.formatNumber = function (value) {
  return new Intl.NumberFormat().format(value);
};
