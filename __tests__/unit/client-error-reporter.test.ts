import {describe, expect, it, vi} from "vitest";
import {buildPayload, createReporter, isLocalHost} from "../../.vitepress/theme/clientErrorReporter";

const payload = {message: "boom", source: "/assets/app.js", line: 1, column: 2, path: "/docs/"};

describe("buildPayload", () => {
  it("strips query strings and caps fields", () => {
    expect(buildPayload({
      message: "m".repeat(800),
      source: "https://developer.shopware.com/assets/app.js?v=1",
      line: 3,
      column: 4,
      path: "/docs/?token=secret",
    })).toEqual({
      message: "m".repeat(500),
      source: "https://developer.shopware.com/assets/app.js",
      line: 3,
      column: 4,
      path: "/docs/",
    });
  });

  it.each([
    {message: "", path: "/"},
    {message: "Script error.", path: "/"},
    {message: "ResizeObserver loop completed with undelivered notifications.", path: "/"},
    {message: "boom", source: "chrome-extension://abc/content.js", path: "/"},
    {message: "boom", source: "moz-extension://abc/content.js", path: "/"},
  ])("ignores noise %#", (input) => {
    expect(buildPayload(input)).toBeNull();
  });
});

describe("createReporter", () => {
  it("sends nothing when the page load is not sampled", () => {
    const send = vi.fn();
    const report = createReporter({sampleRate: 0.5, random: () => 0.9, send});
    expect(report(payload)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it("caps reports per page load and drops duplicates", () => {
    const send = vi.fn();
    const report = createReporter({sampleRate: 1, random: () => 0, maxReports: 2, send});
    expect(report(payload)).toBe(true);
    expect(report(payload)).toBe(false);
    expect(report({...payload, line: 2})).toBe(true);
    expect(report({...payload, line: 3})).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("ignores null payloads and send failures", () => {
    const report = createReporter({sampleRate: 1, random: () => 0, send: () => {
      throw new Error("offline");
    }});
    expect(report(null)).toBe(false);
    expect(report(payload)).toBe(true);
  });
});

describe("isLocalHost", () => {
  it("detects local hosts", () => {
    expect(isLocalHost("localhost")).toBe(true);
    expect(isLocalHost("docs.localhost")).toBe(true);
    expect(isLocalHost("127.0.0.1")).toBe(true);
    expect(isLocalHost("developer.shopware.com")).toBe(false);
  });
});
