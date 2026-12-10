import checkMixedContent, {
  getMixedContentErrorMessage,
} from "./check-mixed-content";

describe("checkMixedContent", () => {
  it("should throw on http action from https page", () => {
    expect(() => checkMixedContent("http://example.com", "https:")).toThrow(
      "Mixed content blocked",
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
  it("should fall back to window.location.protocol when pageLocation is not a string", () => {
    // pageLocation non-string skips URL parsing, pageProtocol defaults at line 33
    expect(() => checkMixedContent("http://example.com", null)).not.toThrow();
  });

  it("should fall back to window.location.protocol when absolute pageLocation is unparseable", () => {
    // pageLocation matches https?:// but new URL() throws - falls back, continues detection
    expect(() =>
      checkMixedContent("http://example.com", "https://"),
    ).not.toThrow();
  });
  it("should not throw on invalid absolute pageLocation", () => {
    // unparseable absolute URL passed as pageLocation falls back to window.location.protocol
    expect(() =>
      checkMixedContent("http://example.com", "not-a-url"),
    ).not.toThrow();
  });
  it("should handle malformed absolute pageLocation by falling back to window.location.protocol", () => {
    // Invalid absolute URL that fails URL constructor - covers catch at line 18
    expect(() =>
      checkMixedContent("https://example.com", "https://invalid"),
    ).not.toThrow();
  });

  it("should handle malformed relative pageLocation by falling back to window.location.protocol", () => {
    // Invalid relative URL that fails URL constructor - covers catch at line 27
    expect(() =>
      checkMixedContent("https://example.com", "not-a-valid-protocol"),
    ).not.toThrow();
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
    ).toThrow("Mixed content blocked");
  });
  it("should preserve relative and empty actions", () => {
    expect(() => checkMixedContent("", "https:")).not.toThrow();
    expect(() => checkMixedContent("./portal/logout", "https:")).not.toThrow();
  });
  it("should resolve HTTP shorthand and reject malformed actions", () => {
    expect(() => checkMixedContent("http:example.com", "https:")).toThrow(
      "Mixed content blocked",
    );
    expect(() => checkMixedContent("invalid://[x", "https:")).toThrow(
      "Invalid captive portal form action URL",
    );
  });
});
describe("getMixedContentErrorMessage", () => {
  it("returns mixed content message for Mixed Content errors", () => {
    const error = new Error("Mixed Content: The captive portal form uses HTTP");
    expect(getMixedContentErrorMessage(error)).toBe(
      "Mixed Content: The captive portal form uses HTTP",
    );
  });
  it("returns invalid URL message for configuration errors", () => {
    const error = new Error(
      "Invalid captive portal form action URL. Configure the captive portal form action to use a valid HTTPS or HTTP URL.",
    );
    expect(getMixedContentErrorMessage(error)).toContain(
      "Invalid captive portal form action URL",
    );
  });
  it("returns generic error message for unknown errors", () => {
    const error = new Error("Some random error");
    expect(getMixedContentErrorMessage(error)).toBe(
      "Security/Network Error: Unable to submit the captive portal form. Check your connection and try again.",
    );
  });
  it("returns generic error message for network errors", () => {
    const error = new Error("Network request failed");
    expect(getMixedContentErrorMessage(error)).toBe(
      "Security/Network Error: Unable to submit the captive portal form. Check your connection and try again.",
    );
  });
});
