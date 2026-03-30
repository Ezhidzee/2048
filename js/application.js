// Wait till the browser is ready to render the game (avoids glitches)
window.requestAnimationFrame(function () {
  new LeaderboardApp("api/leaderboard");
  new GameManager(4, KeyboardInputManager, HTMLActuator, LocalStorageManager);
});
