import assert from "node:assert/strict";
import worker from "../dist/server/index.js";
const base = 'http://127.0.0.1:4174',
    env = { WS_LOCAL_PREVIEW: '1' };
const root = await worker.fetch(new Request(base + "/"), env);
assert.equal(root.status, 200);
assert.match(await root.text(), /WS Room Visualizer/);
for (let path of [
  "/app.js",
  "/mask-engine.js",
  "/seg-worker.js",
  "/detection.js",
  "/extra-rooms.js",
  "/style.css",
  "/assets/rooms2.webp",
  "/assets/rooms3.webp",
])
  assert.equal((await worker.fetch(new Request(base + path), env)).status, 200);
let status = await worker.fetch(new Request(base + "/api/status"), env);
assert.equal((await status.json()).version, 6);
let req = (route, body) =>
  new Request(base + route, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify(body),
  });
const credentials = {
  accountId: "a".repeat(32),
  token: "z".repeat(32),
  image: "data:image/jpeg;base64,AAAA",
};
assert.equal((await worker.fetch(req("/api/analyze", {}), {})).status, 401);
assert.equal((await worker.fetch(req("/api/analyze", {}), env)).status, 400);
assert.equal(
  (
    await worker.fetch(
      req("/api/analyze", { ...credentials, image: "https://bad" }),
      env,
    )
  ).status,
  400,
);
const old = globalThis.fetch;
const analysis = {
  category: "Bathroom",
  surfaces: [
    {
      type: "floor",
      poly: [
        [0, 0.5],
        [1, 0.5],
        [1, 1],
        [0, 1],
      ],
      quad: [
        [0, 0.5],
        [1, 0.5],
        [1, 1],
        [0, 1],
      ],
      holes: [],
      seed: [0.5, 0.9],
    },
  ],
  objects: [
    {
      label: "toilet",
      box: [0.2, 0.5, 0.4, 0.8],
      poly: [
        [0.2, 0.5],
        [0.4, 0.5],
        [0.4, 0.8],
        [0.2, 0.8],
      ],
    },
  ],
};
let called = 0,
  mode = "gemma",
  testResponse = "blue";
globalThis.fetch = async (url, opts) => {
  called++;
  assert.match(
    url,
    /api\.cloudflare\.com\/client\/v4\/accounts\/a{32}\/ai\/run\/@cf\//,
  );
  assert.equal(opts.headers.Authorization, "Bearer " + "z".repeat(32));
  let body = JSON.parse(opts.body);
  if (mode === "gemma") {
    assert.match(url, /gemma-4-26b-a4b-it$/);
    assert.equal(body.messages[1].content[0].image_url.url, credentials.image);
    return Response.json({
      success: true,
      result: {
        choices: [{ message: { content: testResponse } }],
        usage: { prompt_tokens: 100, completion_tokens: 2 },
      },
    });
  }
  if (mode === "moon") {
    assert.match(url, /moondream3.1-9B-A2B$/);
    assert.equal(body.task, "query");
    assert.equal(body.image, credentials.image);
    return Response.json({ success: true, result: { answer: testResponse } });
  }
  if (mode === "unknown")
    return Response.json({ success: true, result: { status: "ok" } });
  if (mode === "auth")
    return Response.json(
      {
        success: false,
        errors: [{ code: 10000, message: "sensitive provider details" }],
      },
      { status: 403 },
    );
};
try {
  let r = await worker.fetch(
      req("/api/check", { ...credentials, expectedColor: "blue" }),
      env,
    ),
    p = await r.json();
  assert.equal(r.status, 200);
  assert.equal(p.visionVerified, true);
  assert.equal(p.diagnostic.usage.prompt_tokens, 100);
  r = await worker.fetch(
    req("/api/check", { ...credentials, expectedColor: "red" }),
    env,
  );
  assert.equal(r.status, 422);
  testResponse = JSON.stringify(analysis);
  r = await worker.fetch(req("/api/analyze", credentials), env);
  p = await r.json();
  assert.equal(r.status, 200);
  assert.equal(p.analysis.objects[0].label, "toilet");
  assert.equal(p.analysis.objects[0].poly.length, 4);
  mode = "moon";
  r = await worker.fetch(
    req("/api/analyze", { ...credentials, model: "moon" }),
    env,
  );
  assert.equal(r.status, 200);
  mode = "unknown";
  r = await worker.fetch(req("/api/analyze", credentials), env);
  p = await r.json();
  assert.equal(r.status, 502);
  assert.equal(p.diagnostic.receivedResponse, false);
  mode = "auth";
  r = await worker.fetch(req("/api/analyze", credentials), env);
  p = await r.json();
  assert.equal(r.status, 502);
  assert.equal(p.diagnostic.httpStatus, 403);
  assert.equal(p.diagnostic.errorCodes[0], 10000);
  assert.ok(!JSON.stringify(p).includes("sensitive provider details"));
  assert.ok(!JSON.stringify(p).includes(credentials.token));
  assert.equal(called, 6);
} finally {
  globalThis.fetch = old;
}
console.log(
  "Passed: real vision challenge validation, documented Gemma & Moondream payloads, two response shapes, invalid response, upstream auth, protected objects, and no credential leakage (mock upstream).",
);
