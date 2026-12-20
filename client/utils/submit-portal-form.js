import {t} from "ttag";

const submitPortalForm = (form, pageUrl = window.location.href) => {
  if (!form) {
    console.error("Captive portal form is missing");
    return t`CP_SUBMIT_FAILED`;
  }
  const page = new URL(pageUrl);
  let destination;
  try {
    destination = new URL(
      Element.prototype.getAttribute.call(form, "action") || "",
      page,
    );
  } catch {
    console.error("Invalid captive portal form action");
    return t`CP_INVALID_URL`;
  }
  if (!["http:", "https:"].includes(destination.protocol)) {
    console.error("Invalid captive portal form action");
    return t`CP_INVALID_URL`;
  }
  if (page.protocol === "https:" && destination.protocol === "http:") {
    console.error("Blocked insecure captive portal form action");
    return t`CP_MIXED_CONTENT`;
  }
  try {
    form.submit();
    return null;
  } catch (error) {
    console.error("Captive portal form submission failed", error);
    return t`CP_SUBMIT_FAILED`;
  }
};

export default submitPortalForm;
