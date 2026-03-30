function ApiClient(baseUrl) {
  this.baseUrl = baseUrl;
}

ApiClient.prototype.request = function (url, options) {
  return fetch(url, options).then(function (response) {
    return response.json().catch(function () {
      return {};
    }).then(function (payload) {
      if (!response.ok) {
        throw new Error(payload.error || "Request failed.");
      }

      return payload;
    });
  });
};

ApiClient.prototype.getLeaderboard = function (limit) {
  var query = typeof limit === "number" ? "?limit=" + limit : "";
  return this.request(this.baseUrl + query, {
    method: "GET",
    headers: {
      "Accept": "application/json"
    }
  });
};

ApiClient.prototype.submitScore = function (payload) {
  return this.request(this.baseUrl, {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
};
