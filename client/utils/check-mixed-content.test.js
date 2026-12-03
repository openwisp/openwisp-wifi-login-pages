import checkMixedContent from "./check-mixed-content";

describe("checkMixedContent", () => {
  it("should throw on http action from https page", () => {
    expect(() => checkMixedContent("http://example.com", "https:")).toThrow(
      "Mixed Content",
    );
  });

  it("should not throw on https action from https page", () => {
    expect(() =>
      checkMixedContent("https://example.com", "https:"),
    ).not.toThrow();
  });

  it("should not throw on http action from http page", () => {
    expect(() =>
      checkMixedContent("http://example.com", "http:"),
    ).not.toThrow();
  });

  it("should not throw if actionUrl is missing or invalid", () => {
    expect(() => checkMixedContent(null, "https:")).not.toThrow();
    expect(() => checkMixedContent(undefined, "https:")).not.toThrow();
  });

  it("should allow protocol-relative actions on HTTPS pages", () => {
    expect(() =>
      checkMixedContent("//example.com/logout", "https:"),
    ).not.toThrow();
  });

  it("should detect relative HTTP-like actions against an HTTPS page URL", () => {
    expect(() =>
      checkMixedContent("/logout", "https://portal.example/status"),
    ).not.toThrow();
    expect(() =>
      checkMixedContent(
        "http://example.com/logout",
        "https://portal.example/status",
      ),
    ).toThrow("Mixed Content");
  });

  it("should preserve relative and empty actions", () => {
    expect(() => checkMixedContent("", "https:")).not.toThrow();
    expect(() => checkMixedContent("./portal/logout", "https:")).not.toThrow();
  });

  it("should resolve HTTP shorthand and reject malformed actions", () => {
    expect(() => checkMixedContent("http:example.com", "https:")).toThrow(
      "Mixed Content",
    );
    expect(() => checkMixedContent("invalid://[x", "https:")).toThrow(
      "Invalid captive portal form action URL",
    );
  });
});
