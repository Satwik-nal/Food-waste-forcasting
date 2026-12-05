async function requestJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      if (body && body.detail) {
        detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
      }
    } catch {
      // ignore non-JSON error bodies
    }
    const err = new Error(detail);
    err.status = response.status;
    throw err;
  }
  return response.json();
}

async function requestOptionalJson(url) {
  const response = await fetch(url);
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      if (body && body.detail) {
        detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
      }
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(detail);
  }
  return response.json();
}

export function fetchHealth() {
  return requestJson("/api/health");
}

export function fetchMeta() {
  return requestJson("/api/meta");
}

export function fetchRecommend(context) {
  return requestJson("/api/recommend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(context),
  });
}

export function fetchStaffSheet(prepQuantity, menuType) {
  return requestJson("/api/staff-sheet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prep_quantity: prepQuantity, menu_type: menuType }),
  });
}

export function fetchMetrics() {
  return requestOptionalJson("/api/metrics");
}

export function fetchImpact() {
  return requestOptionalJson("/api/impact");
}

export function fetchTestPredictions() {
  return requestOptionalJson("/api/test-predictions");
}

export function fetchHistory(days = 30) {
  return requestOptionalJson(`/api/history?days=${days}`);
}
