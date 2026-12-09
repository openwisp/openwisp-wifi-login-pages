const checkMixedContent = (
  actionUrl,
  pageLocation = window.location.protocol,
) => {
  if (typeof actionUrl !== "string" || actionUrl.trim() === "") {
    return;
  }

  let pageProtocol;
  let pageBase = window.location.href;
  if (typeof pageLocation === "string") {
    if (/^https?:\/\//i.test(pageLocation)) {
      try {
        const pageUrl = new URL(pageLocation);
        pageProtocol = pageUrl.protocol;
        pageBase = pageUrl.href;
      } catch {
        pageProtocol = window.location.protocol;
        pageBase = window.location.href;
      }
    } else if (/^https?:$/i.test(pageLocation)) {
      pageProtocol = pageLocation.toLowerCase();
      pageBase = `${pageProtocol}//${window.location.host || "localhost"}${window.location.pathname || "/"}`;
    } else {
      try {
        pageProtocol = new URL(pageLocation, window.location.href).protocol;
      } catch {
        pageProtocol = window.location.protocol;
      }
    }
  }

  if (!pageProtocol) {
    pageProtocol = window.location.protocol;
  }

  let destinationUrl;
  try {
    destinationUrl = new URL(actionUrl, pageBase);
  } catch {
    throw new Error(
      "Invalid captive portal form action URL. Configure the captive portal form action to use a valid HTTPS or HTTP URL.",
    );
  }

  if (pageProtocol === "https:" && destinationUrl.protocol === "http:") {
    throw new Error(
      "Mixed Content: The captive portal form uses HTTP, which is blocked from an HTTPS page. Configure the captive portal form action to use HTTPS.",
    );
  }
};

export const getMixedContentErrorMessage = (error) => {
  if (error.message.includes("Mixed Content")) {
    return error.message;
  }
  if (error.message.includes("Invalid captive portal form action URL")) {
    return error.message;
  }
  return "Security/Network Error: Unable to submit the captive portal form. Check your connection and try again.";
};

export default checkMixedContent;
