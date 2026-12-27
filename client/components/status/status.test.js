/* eslint-disable prefer-promise-reject-errors */
import axios from "axios";
import {shallow} from "enzyme";
import PropTypes from "prop-types";
import React from "react";
import {Cookies} from "react-cookie";
import {CircularProgressbarWithChildren} from "react-circular-progressbar";
import {filesize as formatBytes} from "filesize";
import ShallowRenderer from "react-test-renderer/shallow";
import {toast} from "react-toastify";
import {addLocale, t, useLocale} from "ttag";
import getConfig from "../../utils/get-config";
import loadTranslation from "../../utils/load-translation";
import logError from "../../utils/log-error";
import tick from "../../utils/tick";
import Status from "./status";
import validateToken from "../../utils/validate-token";
import {initialState} from "../../reducers/organization";
import Modal from "../../utils/modal";
import {
  beginContinuation,
  bindContinuation,
  readContinuation,
} from "../../utils/continuation";
import {
  localStorage as safeLocalStorage,
  sessionStorage,
} from "../../utils/storage";
import {mapStateToProps, mapDispatchToProps} from "./index";

jest.mock("axios");
jest.mock("../../utils/get-config");
jest.mock("../../utils/load-translation");
jest.mock("../../utils/log-error");
jest.mock("../../utils/validate-token");
jest.mock("../../utils/history");
logError.mockImplementation(jest.fn());

const defaultConfig = getConfig("default");
const links = [
  {
    text: {
      en: "link-1",
    },
    url: "/link1.com",
  },
  {
    text: {
      en: "link-2",
    },
    url: "/link2.com",
    authenticated: false,
  },
  {
    text: {
      en: "link-3",
    },
    url: "/link3.com",
    authenticated: true,
  },
];

const getLinkText = (wrapper, selector) => {
  const texts = [];
  wrapper.find(selector).forEach((node) => {
    texts.push(node.text());
  });
  return texts;
};

const createTestProps = (props) => ({
  language: "en",
  orgSlug: "default",
  orgName: "default name",
  statusPage: {...defaultConfig.components.status_page},
  cookies: new Cookies(),
  settings: {...defaultConfig.settings, payment_requires_internet: true},
  captivePortalLoginForm: {
    ...defaultConfig.components.captive_portal_login_form,
  },
  captivePortalLogoutForm: {
    ...defaultConfig.components.captive_portal_logout_form,
  },
  captivePortalSyncAuth: false,
  location: {
    search: "?macaddr=4e:ed:11:2b:17:ae",
  },
  internetMode: false,
  planExhausted: false,
  logout: jest.fn(),
  setUserData: jest.fn(),
  userData: {},
  setTitle: jest.fn(),
  navigate: jest.fn(),
  setInternetMode: jest.fn(),
  setPlanExhausted: jest.fn(),
  defaultLanguage: defaultConfig.default_language,
  ...props,
});

// mocks response coming from validate token endpoint
const responseData = {
  response_code: "AUTH_TOKEN_VALIDATION_SUCCESSFUL",
  radius_user_token: "o6AQLY0aQjD3yuihRKLknTn8krcQwuy2Av6MCsFB",
  auth_token: "a5BDNY1cPjF3yuihJKNdwTn8krcQwuy2Av6MCsDC",
  username: "tester",
  email: "tester@tester.com",
  is_active: true,
  is_verified: true,
  phone_number: "+237672279436",
  method: "mobile_phone",
};

describe("<Status /> rendering with placeholder translation tags", () => {
  const props = createTestProps();
  props.statusPage.radius_usage_enabled = true;
  it("should render translation placeholder correctly", () => {
    const renderer = new ShallowRenderer();
    const wrapper = renderer.render(<Status {...props} />);
    expect(wrapper).toMatchSnapshot();
  });
});

describe("<Status /> rendering", () => {
  let props;

  it("should render correctly", () => {
    props = createTestProps();
    props.statusPage.radius_usage_enabled = true;
    const renderer = new ShallowRenderer();
    loadTranslation("en", "default");
    const component = renderer.render(<Status {...props} />);
    expect(component).toMatchSnapshot();
  });

  it("should render without authenticated links when not authenticated", () => {
    const prop = createTestProps();
    prop.statusPage.links = links;
    prop.isAuthenticated = false;
    loadTranslation("en", "default");
    const wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const linkText = getLinkText(wrapper, ".status-link");
    expect(linkText).toContain("link-1");
    expect(linkText).toContain("link-2");
    expect(linkText).not.toContain("link-3");
  });

  it("should render with authenticated links when authenticated", () => {
    const prop = createTestProps();
    prop.statusPage.links = links;
    prop.isAuthenticated = true;
    loadTranslation("en", "default");
    const wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const linkText = getLinkText(wrapper, ".status-link");
    expect(linkText).toContain("link-1");
    expect(linkText).not.toContain("link-2");
    expect(linkText).toContain("link-3");
  });

  it("should mapStateToProps and mapDispatchToProps on rendering", () => {
    const state = {
      organization: {
        configuration: defaultConfig,
      },
    };
    const ownProps = {
      cookies: new Cookies(),
    };
    let result = mapStateToProps(state, ownProps);
    expect(result).toEqual({
      statusPage: defaultConfig.components.status_page,
      orgSlug: defaultConfig.slug,
      orgName: defaultConfig.name,
      settings: defaultConfig.settings,
      userData: defaultConfig.userData,
      captivePortalLoginForm:
        defaultConfig.components.captive_portal_login_form,
      captivePortalLogoutForm:
        defaultConfig.components.captive_portal_logout_form,
      captivePortalSyncAuth: defaultConfig.captive_portal_sync_auth,
      isAuthenticated: defaultConfig.isAuthenticated,
      cookies: ownProps.cookies,
      language: defaultConfig.language,
      defaultLanguage: defaultConfig.default_language,
    });
    const dispatch = jest.fn();
    result = mapDispatchToProps(dispatch);
    expect(result).toEqual({
      logout: expect.any(Function),
      setUserData: expect.any(Function),
      setInternetMode: expect.any(Function),
      setPlanExhausted: expect.any(Function),
      setTitle: expect.any(Function),
      authenticate: expect.any(Function),
    });
  });
});

describe("<Status /> usage rendering helpers", () => {
  let wrapper;
  const usageCheck = {
    attribute: "Max-Daily-Session",
    op: ":=",
    value: "10800",
    result: 5400,
    type: "seconds",
  };

  beforeEach(() => {
    loadTranslation("en", "default");
    wrapper = shallow(<Status {...createTestProps()} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
  });

  it("should return the correct usage color thresholds", () => {
    const instance = wrapper.instance();
    const cases = [
      {
        value: 0,
        result: 0,
        usageClass: "usage-low",
      },
      {
        result: 0,
        value: 100,
        usageClass: "usage-low",
      },
      {
        result: 50,
        usageClass: "usage-low",
      },
      {
        value: 10800,
        result: 5400,
        usageClass: "usage-low",
      },
      {
        result: 51,
        usageClass: "usage-medium",
      },
      {
        result: 79,
        usageClass: "usage-medium",
      },
      {
        result: 80,
        usageClass: "usage-medium",
      },
      {
        result: 81,
        usageClass: "usage-high",
      },
      {
        result: 100,
        usageClass: "usage-high",
      },
    ];
    cases.forEach(({value = 100, result, usageClass}) => {
      expect(instance.getUsageClass(value, result)).toBe(usageClass);
    });
  });

  it("should render the circular usage content in all color zones", () => {
    const instance = wrapper.instance();
    const cases = [
      {
        usageClass: "usage-low",
        icon: "timer",
      },
      {
        usageClass: "usage-medium",
        icon: "timer",
      },
      {
        usageClass: "usage-high",
        icon: "timer",
      },
    ];
    cases.forEach(({usageClass, icon}) => {
      const element = shallow(
        instance.renderUsageCheckContentSmall(
          usageCheck,
          usageClass,
          icon,
          "USAGE_TIME",
        ),
      );
      expect(element.find(".usage-check-header").text()).toContain(
        "USAGE_TIME",
      );
      expect(element.find(".usage-check-used").text()).toContain(
        "1TIME_HOUR_ABBR\u00a030TIME_MINUTE_ABBR\nUSAGE_USED_OF 3TIME_HOUR_ABBR",
      );
      expect(element.find(".usage-progress-details")).toHaveLength(1);
      expect(element.find(".usage-progress-remaining").text()).toBe(
        "USAGE_REMAINING",
      );
      const progressbar = element.find(CircularProgressbarWithChildren);
      expect(progressbar.exists()).toBe(true);
      expect(progressbar.prop("value")).toBe(5400);
      expect(progressbar.prop("maxValue")).toBe("10800");
      expect(progressbar.prop("styles")).toBeUndefined();
    });
  });
  it("should render the horizontal usage content in all color zones", () => {
    const instance = wrapper.instance();
    const cases = [
      {
        usageClass: "usage-low",
        icon: "timer",
      },
      {
        usageClass: "usage-medium",
        icon: "timer",
      },
      {
        usageClass: "usage-high",
        icon: "timer",
      },
    ];
    cases.forEach(({usageClass, icon}) => {
      const element = shallow(
        instance.renderUsageCheckContentBig(
          usageCheck,
          usageClass,
          icon,
          "USAGE_TIME",
        ),
      );

      expect(element.find(".usage-check-header").text()).toContain(
        "USAGE_TIME",
      );
      expect(element.find(".usage-progress-bar-fill").prop("style")).toEqual({
        width: "50%",
      });
      expect(element.find(".usage-progress-summary-used").text()).toContain(
        "USAGE_USED_OF",
      );
      expect(
        element.find(".usage-progress-summary-remaining").text(),
      ).toContain("USAGE_REMAINING");
    });
  });

  it("should skip unsupported usage types in the status usage list", () => {
    const prop = createTestProps();
    prop.statusPage.radius_usage_enabled = true;
    prop.isAuthenticated = true;
    const component = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });

    component.setState({
      showUsageOverview: true,
      radiusUsageSpinner: false,
      userChecks: [
        {
          attribute: "Unknown-Usage",
          op: ":=",
          value: "100",
          result: 10,
          type: "unsupported",
        },
      ],
      userPlan: {},
      userInfo: {},
      activeSessions: [],
      pastSessions: [],
      sessionsToLogout: [],
      loadSpinner: false,
      upgradePlans: [],
      warningMessage: null,
      modalActive: false,
      rememberMe: false,
      showUpgradeBtn: true,
    });

    expect(component.find(".usage-box-inner-big")).toHaveLength(0);
    expect(component.find(".usage-box-inner-small")).toHaveLength(0);
  });

  it("should render byte usage values with filesize formatting", () => {
    const instance = wrapper.instance();
    const element = shallow(
      instance.renderUsageCheckContentBig(
        {
          attribute: "Max-All-Session-Octets",
          op: ":=",
          value: 2048,
          result: 1536,
          type: "bytes",
        },
        "usage-low",
        "data",
        "USAGE_DATA",
      ),
    );

    expect(element.find(".usage-check-header").text()).toContain("USAGE_DATA");
    expect(element.text()).toContain(
      `${formatBytes(1536, {round: 2}).replace(" ", "\u00a0")} USAGE_USED_OF ${formatBytes(2048, {round: 2}).replace(" ", "\u00a0")}`,
    );
    expect(element.find(".usage-progress-bar-fill").prop("style")).toEqual({
      width: "75%",
    });
  });

  it("should render the earliest future reset time for the usage overview", () => {
    const now = 1_700_000_000;
    const dateSpy = jest.spyOn(Date, "now").mockReturnValue(now * 1000);
    const prop = createTestProps();
    prop.statusPage.radius_usage_enabled = true;
    prop.isAuthenticated = true;
    const component = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    component.setState({
      showUsageOverview: true,
      radiusUsageSpinner: false,
      userChecks: [
        {...usageCheck, reset: now - 1},
        {
          ...usageCheck,
          attribute: "Max-Daily-Session-Traffic",
          type: "bytes",
          reset: now + 9000,
        },
        {
          ...usageCheck,
          attribute: "Max-Daily-Session-Time",
          reset: now + 3600,
        },
      ],
      userPlan: {},
      userInfo: {},
      activeSessions: [],
      pastSessions: [],
      sessionsToLogout: [],
      loadSpinner: false,
      upgradePlans: [],
      warningMessage: null,
      modalActive: false,
      rememberMe: false,
      showUpgradeBtn: true,
    });
    expect(component.find(".usage-overview-title").text()).toBe(
      "USAGE_OVERVIEW",
    );
    expect(component.text()).not.toContain("USAGE_OVERVIEW_DESCRIPTION");
    expect(component.find(".usage-reset-info")).toHaveLength(1);
    expect(component.find(".usage-reset-info").text()).toBe(
      "USAGE_LIMITS_RESET_IN 1TIME_HOUR_ABBR",
    );
    dateSpy.mockRestore();
  });

  it("should render the subscription as bold text below the usage overview", () => {
    const prop = createTestProps();
    prop.settings.subscriptions = true;
    prop.statusPage.radius_usage_enabled = true;
    const component = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    component.setState({
      radiusUsageSpinner: false,
      userPlan: {name: "Premium"},
    });
    expect(component.find(".usage-overview h3")).toHaveLength(0);
    expect(component.find(".usage-overview-subscription").text()).toBe(
      "CURRENT_SUBSCRIPTION_TXT\u00a0Premium",
    );
    expect(component.find(".usage-overview-subscription strong").text()).toBe(
      "Premium",
    );
  });

  it("should render the subscription name in the selected language", () => {
    const translatedPlan = "Piano Premium";
    addLocale("test", {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "plural-forms": "nplurals = 2; plural = (n != 1);",
      },
      translations: {
        "": {
          Premium: {
            msgid: "Premium",
            msgstr: [translatedPlan],
          },
        },
      },
    });
    useLocale("test");
    const prop = createTestProps();
    prop.settings.subscriptions = true;
    prop.statusPage.radius_usage_enabled = true;
    const component = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    component.setState({
      radiusUsageSpinner: false,
      userPlan: {name: "Premium"},
    });
    expect(component.find(".usage-overview-subscription strong").text()).toBe(
      translatedPlan,
    );
  });

  it("should use the shared full button class for the upgrade action", () => {
    const prop = createTestProps();
    prop.settings.subscriptions = true;
    prop.statusPage.radius_usage_enabled = true;
    const component = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    component.setState({
      radiusUsageSpinner: false,
      showUpgradeBtn: true,
      userPlan: {is_free: true},
    });
    expect(component.find("#plan-upgrade-btn").hasClass("full")).toBe(true);
  });

  it("should hide the upgrade action when top ups are disabled", () => {
    const prop = createTestProps();
    prop.settings.subscriptions = true;
    prop.statusPage.radius_usage_enabled = true;
    prop.statusPage.top_up_enabled = false;
    const component = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    component.setState({
      radiusUsageSpinner: false,
      showUpgradeBtn: true,
      userPlan: {is_free: true},
    });
    expect(component.find("#plan-upgrade-btn")).toHaveLength(0);
  });

  it("should center the loader in the usage overview while usage data loads", () => {
    const prop = createTestProps();
    prop.statusPage.radius_usage_enabled = true;
    const component = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    expect(component.find(".usage-overview")).toHaveLength(1);
    expect(component.find(".usage-overview-loader")).toHaveLength(1);
    expect(component.find(".usage-overview-title")).toHaveLength(0);
  });

  it("should format reset times longer than a day with days", () => {
    const now = 1_700_000_000;
    const dateSpy = jest.spyOn(Date, "now").mockReturnValue(now * 1000);
    expect(
      wrapper.instance().getResetTimeRemaining(now + 3 * 86400 + 9000),
    ).toBe("3TIME_DAY_ABBR\u00a02TIME_HOUR_ABBR\u00a030TIME_MINUTE_ABBR");

    dateSpy.mockRestore();
  });

  it("should handle getUserCheckFormattedValue edge cases", () => {
    const instance = wrapper.instance();

    // Non-numeric values should return N/A placeholder
    expect(instance.getUserCheckFormattedValue("foo", "bytes", "bar")).toBe(
      "N/A",
    );

    // Bytes remaining equals zero should return 0
    expect(instance.getUserCheckFormattedValue(100, "bytes", 100)).toBe(
      formatBytes(0, {round: 2}).replace(" ", "\u00a0"),
    );

    // Seconds remaining equals zero should return 0
    expect(instance.getUserCheckFormattedValue(60, "seconds", 60)).toBe(
      "0TIME_MINUTE_ABBR",
    );

    // Default type should return numeric remaining as string
    expect(instance.getUserCheckFormattedValue(100, "custom", 20)).toBe("80");
  });

  it("should format remaining seconds when only minutes are present", () => {
    const instance = wrapper.instance();
    // total 300s, used 240s => remaining 60s => 1 minute
    expect(instance.getUserCheckFormattedValue(300, "seconds", 240)).toBe(
      "1TIME_MINUTE_ABBR",
    );
  });

  it("should format used values for seconds and bytes correctly", () => {
    const instance = wrapper.instance();

    // Seconds: used 5400 (1h30m) of total 9000 (2h30m)
    expect(instance.getUserCheckUsedValue(9000, "seconds", 5400)).toBe(
      "1TIME_HOUR_ABBR\u00a030TIME_MINUTE_ABBR USAGE_USED_OF 2TIME_HOUR_ABBR\u00a030TIME_MINUTE_ABBR",
    );

    // Bytes: used 0 should include the byte unit
    expect(instance.getUserCheckUsedValue(2048, "bytes", 0)).toBe(
      `${formatBytes(0, {round: 2}).replace(" ", "\u00a0")} USAGE_USED_OF ${formatBytes(2048, {round: 2}).replace(" ", "\u00a0")}`,
    );

    expect(instance.getUserCheckUsedValue(3072, "bytes", 1536)).toContain(
      "\u00a0",
    );
  });

  it("should return session and user info shapes and default usage color", () => {
    const instance = wrapper.instance();

    const sessionInfo = instance.getSessionInfo();
    expect(sessionInfo.header).toHaveProperty("start_time");
    expect(sessionInfo.header).toHaveProperty("stop_time");

    const userInfo = instance.getUserInfo();
    expect(userInfo).toHaveProperty("status");
    expect(userInfo).toHaveProperty("email");

    // Default usage color when value is zero or non-numeric
    expect(instance.getUsageClass(0, 0)).toBe("usage-low");
    expect(instance.getUsageClass("", 10)).toBe("usage-low");
  });

  it("should show unavailable usage without rendering a meter", () => {
    const prop = createTestProps();
    prop.statusPage.radius_usage_enabled = true;
    const component = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    component.setState({
      showUsageOverview: true,
      radiusUsageSpinner: false,
      userChecks: [
        {...usageCheck, result: null},
        {...usageCheck, attribute: "Invalid-Usage", result: "not-a-number"},
      ],
    });
    expect(component.find(".usage-check-unavailable")).toHaveLength(2);
    expect(component.find(CircularProgressbarWithChildren)).toHaveLength(0);
    expect(component.find(".usage-progress-bar-fill")).toHaveLength(0);
  });

  it("should hide reset time info when the reset time has passed", () => {
    const now = 1_700_000_000;
    const dateSpy = jest.spyOn(Date, "now").mockReturnValue(now * 1000);
    const prop = createTestProps();
    prop.statusPage.radius_usage_enabled = true;
    prop.isAuthenticated = true;
    const component = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    component.setState({
      showUsageOverview: true,
      radiusUsageSpinner: false,
      userChecks: [{...usageCheck, reset: now - 1}],
      userPlan: {},
      userInfo: {},
      activeSessions: [],
      pastSessions: [],
      sessionsToLogout: [],
      loadSpinner: false,
      upgradePlans: [],
      warningMessage: null,
      modalActive: false,
      rememberMe: false,
      showUpgradeBtn: true,
    });

    expect(component.find(".usage-reset-info")).toHaveLength(0);

    dateSpy.mockRestore();
  });

  it("should render translated warning messages", () => {
    const translatedWarning = "Your data limit has been reached";
    addLocale("test", {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "plural-forms": "nplurals = 2; plural = (n != 1);",
      },
      translations: {
        "": {
          USAGE_LIMIT_EXHAUSTED_TXT: {
            msgid: "USAGE_LIMIT_EXHAUSTED_TXT",
            msgstr: [translatedWarning],
          },
        },
      },
    });
    useLocale("test");
    const prop = createTestProps();
    prop.statusPage.radius_usage_enabled = true;
    const component = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    component.setState({
      radiusUsageSpinner: false,
      warningMessage: "USAGE_LIMIT_EXHAUSTED_TXT",
    });
    expect(component.find(".important strong").text()).toBe(translatedWarning);
  });

  it("should use a static translation for the default warning message", () => {
    const translatedWarning = "Translated default warning";
    jest.isolateModules(() => {
      jest.doMock("ttag", () => ({
        t: (strings, ...values) => {
          const text = String.raw({raw: strings}, ...values);
          return text === "USAGE_LIMIT_EXHAUSTED_TXT"
            ? translatedWarning
            : text;
        },
        gettext: (text) => text,
        addLocale: jest.fn(),
        useLocale: jest.fn(),
      }));
      // eslint-disable-next-line global-require
      const StatusWithMockedTtag = require("./status").default;
      const prop = createTestProps();
      prop.statusPage.radius_usage_enabled = true;
      const component = shallow(<StatusWithMockedTtag {...prop} />, {
        context: {setLoading: jest.fn()},
        disableLifecycleMethods: true,
      });
      component.setState({
        radiusUsageSpinner: false,
        warningMessage: "USAGE_LIMIT_EXHAUSTED_TXT",
      });
      expect(component.find(".important strong").text()).toBe(
        translatedWarning,
      );
    });
  });

  it("should skip empty status content lines", () => {
    jest.isolateModules(() => {
      jest.doMock("ttag", () => ({
        t: (strings, ...values) => {
          const text = String.raw({raw: strings}, ...values);
          if (text === "STATUS_CONTENT") {
            return "First line\n\nSecond line";
          }
          return text;
        },
        gettext: (text) => text,
        addLocale: jest.fn(),
        useLocale: jest.fn(),
      }));

      // Re-require Status with the mocked ttag module.
      // eslint-disable-next-line global-require
      const StatusWithMockedTtag = require("./status").default;
      const component = shallow(
        <StatusWithMockedTtag {...createTestProps()} />,
        {
          context: {setLoading: jest.fn()},
          disableLifecycleMethods: true,
        },
      );

      const contentBlocks = component
        .find(".status-content")
        .filterWhere(
          (node) =>
            node.text() === "First line" || node.text() === "Second line",
        );

      expect(contentBlocks).toHaveLength(2);
      expect(component.text()).toContain("First line");
      expect(component.text()).toContain("Second line");
    });
  });

  it("should update the rendered usage variant when the screen is resized", () => {
    const prop = createTestProps();
    prop.statusPage.radius_usage_enabled = true;
    const component = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    component.setState({
      screenWidth: 657,
      showUsageOverview: true,
      radiusUsageSpinner: false,
      userChecks: [usageCheck],
      userPlan: {},
      userInfo: {},
      activeSessions: [],
      pastSessions: [],
      sessionsToLogout: [],
      loadSpinner: false,
      upgradePlans: [],
      warningMessage: null,
      modalActive: false,
      rememberMe: false,
      showUpgradeBtn: true,
    });
    expect(component.find(".usage-box-inner-big")).toHaveLength(1);
    expect(component.find(".usage-box-inner-small")).toHaveLength(0);
    expect(component.find(".usage-progress-bar-fill").exists()).toBe(true);
    expect(component.find(CircularProgressbarWithChildren).exists()).toBe(
      false,
    );
    const originalWidth = window.innerWidth;
    window.innerWidth = 480;
    component.instance().updateScreenWidth();
    expect(component.find(".usage-box-inner-big")).toHaveLength(0);
    expect(component.find(".usage-box-inner-small")).toHaveLength(1);
    expect(component.find(".usage-progress-bar-fill").exists()).toBe(false);
    expect(component.find(CircularProgressbarWithChildren).exists()).toBe(true);
    window.innerWidth = originalWidth;
  });

  // Verify each display mode at its responsive breakpoint and representative widths.
  it.each([
    {configuredMode: undefined, width: 480, radial: true},
    {configuredMode: undefined, width: 481, radial: false},
    {configuredMode: "disabled", width: 320, radial: false},
    {configuredMode: "disabled", width: 656, radial: false},
    {configuredMode: "disabled", width: 1200, radial: false},
    {configuredMode: "small", width: 320, radial: true},
    {configuredMode: "small", width: 767, radial: true},
    {configuredMode: "small", width: 768, radial: false},
    {configuredMode: "small", width: 1200, radial: false},
    {configuredMode: "narrow", width: 480, radial: true},
    {configuredMode: "narrow", width: 481, radial: false},
    {configuredMode: "narrow", width: 1200, radial: false},
  ])(
    "should render radial=$radial for mode=$configuredMode at $width pixels",
    ({configuredMode, width, radial}) => {
      const prop = createTestProps();
      prop.statusPage.radius_usage_enabled = true;
      prop.statusPage.radial_usage_display = configuredMode;
      const component = shallow(<Status {...prop} />, {
        context: {setLoading: jest.fn()},
        disableLifecycleMethods: true,
      });
      component.setState({
        screenWidth: width,
        showUsageOverview: true,
        radiusUsageSpinner: false,
        userChecks: [usageCheck],
      });
      expect(component.find(CircularProgressbarWithChildren).exists()).toBe(
        radial,
      );
      expect(component.find(".usage-progress-bar-fill").exists()).toBe(!radial);
      expect(component.find(".usage-box-inner-small")).toHaveLength(
        radial ? 1 : 0,
      );
      expect(component.find(".usage-box-inner-big")).toHaveLength(
        radial ? 0 : 1,
      );
    },
  );
});

describe("<Status /> interactions", () => {
  // eslint-disable-next-line
  let props;
  let wrapper;

  beforeEach(() => {
    Status.contextTypes = {
      setLoading: PropTypes.func,
      getLoading: PropTypes.func,
    };
    validateToken.mockClear();
    loadTranslation("en", "default");
  });

  afterEach(() => {
    const cookies = new Cookies();
    [
      "default_mustLogin",
      "default_mustLogout",
      "default_logoutFormSubmitted",
      "default_repeatLogin",
      "default_captivePortalLogoutOnly",
    ].forEach((key) => {
      cookies.remove(key, {path: "/"});
      safeLocalStorage.removeItem(key);
    });
    cookies.remove("default_macaddr");
    cookies.remove("default_proceedToPayment", {path: "/"});
    safeLocalStorage.removeItem("default_proceedToPayment");
    axios.mockReset();
    jest.resetAllMocks();
    jest.restoreAllMocks();
    jest.clearAllMocks();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it("should call logout function when logout button is clicked", async () => {
    axios
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [
            {
              session_id: 1,
              start_time: "2020-09-08T00:22:28-04:00",
              stop_time: "2020-09-08T00:22:29-04:00",
              input_octets: 100000,
              output_octets: 100000,
            },
          ],
          headers: {},
        }),
      );
    props = createTestProps();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    jest.spyOn(wrapper.instance(), "handleLogout");
    wrapper.find(".logout input.button").simulate("click", {});
    await tick();
    expect(wrapper.instance().props.logout).toHaveBeenCalled();
    wrapper.find(".logout input.button").simulate("click", {});
    await tick();
    expect(wrapper.instance().state.activeSessions.length).toBe(1);
    expect(wrapper.instance().props.logout).toHaveBeenCalled();
    expect(wrapper.instance().props.setUserData).toHaveBeenCalledWith(
      initialState.userData,
    );
  });

  it("test componentDidMount lifecycle method", async () => {
    axios
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [
            {
              session_id: 1,
              start_time: "2020-09-08T00:22:28-04:00",
              stop_time: "2020-09-08T00:22:29-04:00",
              input_octets: 100000,
              output_octets: 100000,
            },
          ],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [],
          headers: {},
        }),
      );
    props = createTestProps({
      userData: {...responseData, mustLogin: true},
      location: {
        search: "",
      },
      cookies: new Cookies(),
    });
    props.statusPage.radius_usage_enabled = true;
    validateToken.mockReturnValue(true);
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
    });
    wrapper.instance().componentDidMount();
    await tick();
    expect(wrapper.instance().props.cookies.get("default_macaddr")).toBe(
      undefined,
    );
    expect(setLoading.mock.calls.length).toBe(2);

    const spyToast = jest.spyOn(toast, "error");
    expect(spyToast.mock.calls.length).toBe(0);

    wrapper.setProps({
      location: {
        search: "?macaddr=4e:ed:11:2b:17:ae",
      },
      cookies: new Cookies(),
    });

    const mockRef = {submit: jest.fn()};
    wrapper.instance().loginIframeRef.current = {};
    wrapper.instance().loginFormRef.current = mockRef;
    wrapper.instance().componentDidMount();
    await tick();
    await tick();
    expect(mockRef.submit.mock.calls.length).toBe(1);
  });

  it("should call getUserActiveRadiusSessions with calling_station_id on logout if macaddr is in cookies", async () => {
    axios.mockImplementationOnce(() => Promise.resolve({data: []}));
    const macaddr = "4e:ed:11:2b:17:ae";
    props = createTestProps({
      userData: {...responseData, mustLogin: true},
    }); // macaddr is not in location.search
    props.cookies.set(`${props.orgSlug}_macaddr`, macaddr);
    validateToken.mockReturnValue(true);
    const getUserActiveRadiusSessionsSpy = jest.spyOn(
      Status.prototype,
      "getUserActiveRadiusSessions",
    );
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
    });
    await tick();
    // clear spy from componentDidMount call
    getUserActiveRadiusSessionsSpy.mockClear();
    wrapper.instance().handleLogout(false);
    expect(getUserActiveRadiusSessionsSpy).toHaveBeenCalledWith({
      calling_station_id: macaddr,
    });
  });

  it("test getUserActiveRadiusSessions method", async () => {
    axios
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [
            {
              session_id: 1,
              start_time: "2020-09-08T00:22:28-04:00",
              stop_time: "2020-09-08T00:22:29-04:00",
              input_octets: 100000,
              output_octets: 100000,
            },
          ],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.reject({
          response: {
            status: 401,
            headers: {},
          },
        }),
      );
    props = createTestProps();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    jest.spyOn(wrapper.instance(), "getUserActiveRadiusSessions");
    wrapper.instance().getUserActiveRadiusSessions();
    await tick();
    expect(wrapper.instance().state.activeSessions.length).toBe(0);
    wrapper.instance().getUserActiveRadiusSessions();
    await tick();
    expect(wrapper.instance().state.activeSessions.length).toBe(1);
    wrapper.instance().getUserActiveRadiusSessions();
    await tick();
    expect(wrapper.instance().props.logout.mock.calls.length).toBe(1);
  });

  it("test user info with mobile verification on and different username", async () => {
    validateToken.mockReturnValue(true);
    props = createTestProps();
    props.settings.mobile_phone_verification = true;
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: false,
    });
    wrapper.setProps({userData: responseData});
    await tick();
    expect(wrapper.contains(<span>tester</span>)).toBe(true);
    expect(wrapper.contains(<span>tester@tester.com</span>)).toBe(true);
    expect(wrapper.contains(<span>+237672279436</span>)).toBe(true);
  });

  it("test user info with mobile verification on and same username", async () => {
    validateToken.mockReturnValue(true);
    props = createTestProps();
    props.settings.mobile_phone_verification = true;
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: false,
    });
    const data = {...responseData, username: responseData.email};
    wrapper.setProps({userData: data});
    await tick();
    expect(wrapper.contains(<span>tester</span>)).toBe(false);
    expect(wrapper.contains(<span>tester@tester.com</span>)).toBe(true);
    expect(wrapper.contains(<span>+237672279436</span>)).toBe(true);
  });

  it("test user info with mobile verification off", async () => {
    validateToken.mockReturnValue(true);
    props = createTestProps();
    props.settings.mobile_phone_verification = false;
    const setLoadingMock = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: setLoadingMock},
      disableLifecycleMethods: true,
    });
    wrapper.setProps({
      userData: {
        ...responseData,
        mustLogin: true,
        is_verified: false,
        method: "",
      },
    });
    const spyFn = jest.fn();
    wrapper.instance().loginIframeRef.current = {};
    wrapper.instance().loginFormRef.current = {submit: spyFn};
    wrapper.instance().componentDidMount();
    await tick();
    expect(wrapper.contains(<span>tester</span>)).toBe(true);
    expect(wrapper.contains(<span>+237672279436</span>)).toBe(false);
    expect(wrapper.contains(<span>tester@tester.com</span>)).toBe(true);
    expect(spyFn.mock.calls.length).toBe(1);
    wrapper.instance().handleLoginIframe();
    const mockedSetLoadingCalls = JSON.stringify(setLoadingMock.mock.calls);
    expect(mockedSetLoadingCalls).toBe("[[true],[false]]");
  });

  it("test handleLoginIframe method", async () => {
    props = createTestProps();
    jest.spyOn(toast, "error");
    jest.spyOn(toast, "dismiss");
    jest.spyOn(props.cookies, "set");
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    expect(wrapper.instance().loginIframeRef).toEqual({current: null});
    let mockRef = {};
    wrapper.instance().loginIframeRef.current = mockRef;
    wrapper.instance().componentDidMount();
    wrapper.instance().handleLoginIframe();
    mockRef = {
      contentWindow: {
        location: {
          search: "?reply=true?macaddr=4e:ed:11:2b:17:ae",
        },
      },
      contentDocument: {
        title: "404",
      },
    };
    wrapper.instance().loginIframeRef.current = mockRef;
    wrapper.instance().componentDidMount();
    wrapper.instance().handleLoginIframe();
    expect(wrapper.instance().props.logout.mock.calls.length).toBe(1);
    expect(wrapper.instance().props.cookies.get("default_macaddr")).toBe(
      "4e:ed:11:2b:17:ae",
    );
    expect(props.cookies.set).toHaveBeenCalledWith(
      "default_macaddr",
      "4e:ed:11:2b:17:ae",
      {path: "/"},
    );
    expect(toast.error).toHaveBeenCalledWith("true?macaddr=4e:ed:11:2b:17:ae");
  });

  it("test postMessage event listener firing", async () => {
    props = createTestProps();
    const events = {};
    window.addEventListener = jest.fn((event, callback) => {
      events[event] = callback;
    });
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const handlePostMessageMock = jest.fn();
    wrapper.instance().handlePostMessage = handlePostMessageMock;
    wrapper.instance().componentDidMount();

    events.message({
      origin: "http://localhost",
      data: {message: "RADIUS Error", type: "authError"},
    });
    expect(handlePostMessageMock).toHaveBeenCalledTimes(1);
  });

  it("test handlePostMessage", async () => {
    jest.useFakeTimers();
    props = createTestProps();
    const setLoadingMock = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: setLoadingMock},
      disableLifecycleMethods: true,
    });
    jest.spyOn(toast, "error");
    jest.spyOn(toast, "dismiss");
    jest.spyOn(toast, "info");
    const status = wrapper.instance();

    // Test missing message
    status.handlePostMessage({
      data: {type: "authError"},
      origin: "http://localhost",
    });
    expect(toast.error).toHaveBeenCalledTimes(0);
    expect(toast.dismiss).toHaveBeenCalledTimes(0);
    expect(props.logout).toHaveBeenCalledTimes(0);
    expect(setLoadingMock).toHaveBeenCalledTimes(0);

    // Test missing type
    status.handlePostMessage({
      data: {message: "test"},
      origin: "http://localhost",
    });
    expect(toast.error).toHaveBeenCalledTimes(0);
    expect(toast.dismiss).toHaveBeenCalledTimes(0);
    expect(props.logout).toHaveBeenCalledTimes(0);
    expect(setLoadingMock).toHaveBeenCalledTimes(0);

    // Test event.origin is illegal
    status.handlePostMessage({
      data: {message: "RADIUS Error", type: "authError"},
      origin: "https://example.com",
    });
    expect(toast.error).toHaveBeenCalledTimes(0);
    expect(toast.dismiss).toHaveBeenCalledTimes(0);
    expect(props.logout).toHaveBeenCalledTimes(0);
    expect(setLoadingMock).toHaveBeenCalledTimes(0);

    // Test valid authError message
    wrapper.instance().componentDidMount();
    status.handlePostMessage({
      data: {message: "RADIUS Error", type: "authError"},
      origin: "http://localhost",
    });
    jest.runAllTimers();
    expect(toast.dismiss).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(props.logout).toHaveBeenCalledTimes(1);
    expect(setLoadingMock).toHaveBeenCalledTimes(3);
    expect(setLoadingMock).toHaveBeenLastCalledWith(false);

    toast.dismiss.mockReset();
    props.logout.mockReset();
    setLoadingMock.mockReset();
    expect(props.logout).toHaveBeenCalledTimes(0);

    // Test valid authMessage message
    status.handlePostMessage({
      data: {message: "RADIUS Info", type: "authMessage"},
      origin: "http://localhost",
    });
    expect(toast.dismiss).toHaveBeenCalledTimes(1);
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(props.setPlanExhausted).toHaveBeenCalledTimes(1);
    expect(props.logout).toHaveBeenCalledTimes(0);
    expect(setLoadingMock).toHaveBeenCalledTimes(2);
    expect(setLoadingMock).toHaveBeenLastCalledWith(false);

    toast.info.mockReset();
    toast.dismiss.mockReset();
    props.logout.mockReset();
    setLoadingMock.mockReset();
    props.setPlanExhausted.mockReset();

    // Test valid authMessage with warningMessage and showUpgradeBtn
    status.handlePostMessage({
      data: {
        message: "RADIUS Info",
        type: "authMessage",
        warningMessage: "Custom warning",
        showUpgradeBtn: false,
      },
      origin: "http://localhost",
    });
    expect(toast.dismiss).toHaveBeenCalledTimes(1);
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(props.setPlanExhausted).toHaveBeenCalledTimes(1);
    expect(status.state.warningMessage).toBe("Custom warning");
    expect(status.state.showUpgradeBtn).toBe(false);
    expect(props.logout).toHaveBeenCalledTimes(0);
    expect(setLoadingMock).toHaveBeenCalledTimes(2);
    expect(setLoadingMock).toHaveBeenLastCalledWith(false);

    jest.useRealTimers();
  });

  it("authMessage planExhausted: false skips setPlanExhausted", async () => {
    props = createTestProps();
    const setLoadingMock = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: setLoadingMock},
      disableLifecycleMethods: true,
    });
    jest.spyOn(toast, "info");
    const status = wrapper.instance();
    await status.handlePostMessage({
      data: {
        message: "Informative message",
        type: "authMessage",
        planExhausted: false,
      },
      origin: "http://localhost",
    });
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(props.setPlanExhausted).toHaveBeenCalledTimes(0);
    expect(status.state.warningMessage).toBe("USAGE_LIMIT_EXHAUSTED_TXT");
    expect(setLoadingMock).toHaveBeenCalledTimes(2);
    expect(setLoadingMock).toHaveBeenLastCalledWith(false);
  });

  it("authMessage planExhausted: true calls setPlanExhausted", async () => {
    props = createTestProps();
    const setLoadingMock = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: setLoadingMock},
      disableLifecycleMethods: true,
    });
    jest.spyOn(toast, "info");
    const status = wrapper.instance();
    await status.handlePostMessage({
      data: {
        message: "PLAN_EXHAUSTED_TOAST",
        type: "authMessage",
        warningMessage: "USAGE_LIMIT_EXHAUSTED_TXT",
        planExhausted: true,
      },
      origin: "http://localhost",
    });
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(props.setPlanExhausted).toHaveBeenCalledTimes(1);
    expect(status.state.warningMessage).toBe("USAGE_LIMIT_EXHAUSTED_TXT");
    expect(setLoadingMock).toHaveBeenCalledTimes(2);
    expect(setLoadingMock).toHaveBeenLastCalledWith(false);
  });

  it("authMessage without planExhausted defaults to true", async () => {
    props = createTestProps();
    const setLoadingMock = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: setLoadingMock},
      disableLifecycleMethods: true,
    });
    jest.spyOn(toast, "info");
    const status = wrapper.instance();
    await status.handlePostMessage({
      data: {
        message: "PLAN_EXHAUSTED_TOAST",
        type: "authMessage",
        warningMessage: "USAGE_LIMIT_EXHAUSTED_TXT",
      },
      origin: "http://localhost",
    });
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(props.setPlanExhausted).toHaveBeenCalledTimes(1);
    expect(status.state.warningMessage).toBe("USAGE_LIMIT_EXHAUSTED_TXT");
    expect(setLoadingMock).toHaveBeenCalledTimes(2);
    expect(setLoadingMock).toHaveBeenLastCalledWith(false);
  });

  it("authMessage keeps loader on during payment login redirect", async () => {
    const cookies = new Cookies();
    cookies.set("default_proceedToPayment", true, {path: "/", maxAge: 60});
    props = createTestProps({
      captivePortalSyncAuth: true,
      cookies,
      userData: {},
    });
    props.settings.captive_portal_supports_coa = true;
    const setLoadingMock = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: setLoadingMock},
      disableLifecycleMethods: true,
    });
    jest.spyOn(toast, "info");
    const status = wrapper.instance();
    await status.handlePostMessage({
      data: {message: "RADIUS Info", type: "authMessage"},
      origin: "http://localhost",
    });
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(props.setPlanExhausted).toHaveBeenCalledTimes(1);
    expect(setLoadingMock).toHaveBeenCalledTimes(1);
    expect(setLoadingMock).toHaveBeenLastCalledWith(true);
    expect(props.setUserData).toHaveBeenCalledWith({proceedToPayment: true});
  });

  it.each([
    [false, 1],
    [true, 0],
  ])(
    "handles internet-mode messages when captivePortalSyncAuth is %s",
    async (captivePortalSyncAuth, calls) => {
      props = createTestProps({captivePortalSyncAuth});
      const setLoadingMock = jest.fn();
      wrapper = shallow(<Status {...props} />, {
        context: {setLoading: setLoadingMock},
        disableLifecycleMethods: true,
      });
      const status = wrapper.instance();
      status.handlePostMessage({
        data: {type: "internet-mode"},
        origin: "http://localhost",
      });
      expect(props.setInternetMode).toHaveBeenCalledTimes(calls);
    },
  );

  it("should not perform captive portal login (submit loginFormRef), if user is already authenticated", async () => {
    validateToken.mockReturnValue(true);
    props = createTestProps();
    props.location.search = "";
    props.userData = {
      ...responseData,
      mustLogin: false,
    };
    jest.spyOn(Status.prototype, "getUserActiveRadiusSessions");
    jest.spyOn(Status.prototype, "getUserPastRadiusSessions");
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
    });
    const spyFn = jest.fn();
    wrapper.instance().loginFormRef.current = {submit: spyFn};
    await tick();
    expect(spyFn.mock.calls.length).toBe(0);
    expect(setLoading.mock.calls.length).toBe(2);
    // ensure sessions are loaded too
    expect(Status.prototype.getUserActiveRadiusSessions.mock.calls.length).toBe(
      1,
    );
    expect(Status.prototype.getUserPastRadiusSessions.mock.calls.length).toBe(
      1,
    );
  });

  it("should perform captive portal login (submit loginFormRef), if user is just authenticated", async () => {
    validateToken.mockReturnValue(true);
    props = createTestProps();
    props.location.search = "";
    props.userData = {...responseData, mustLogin: true};
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
    });
    const spyFn = jest.fn();
    const status = wrapper.instance();
    status.loginFormRef.current = {submit: spyFn};
    status.loginIframeRef.current = {submit: jest.fn()};
    const setUserDataMock = status.props.setUserData.mock;
    await tick();

    // userData not set yet
    expect(setUserDataMock.calls.pop()).toEqual(undefined);

    status.handleLoginIframe();
    expect(spyFn.mock.calls.length).toBe(1);
    expect(setUserDataMock.calls.pop()).toEqual([
      {...props.userData, mustLogin: false},
    ]);
  });

  it("should not perform captive portal login (sync auth), if user is already authenticated", async () => {
    validateToken.mockReturnValue(true);
    props = createTestProps({
      captivePortalSyncAuth: true,
      location: {
        search: "macaddr=AA:BB:CC:DD:EE:FF",
      },
      userData: responseData,
    });
    jest.spyOn(Status.prototype, "getUserActiveRadiusSessions");
    jest.spyOn(Status.prototype, "getUserPastRadiusSessions");
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
    });
    wrapper.setProps({
      cookies: new Cookies(),
    });
    const activeSession = {
      session_id: 1,
      start_time: "2021-07-08T00:22:28-04:00",
      stop_time: null,
      input_octets: 0,
      output_octets: 0,
    };
    const pastSession = {
      session_id: 2,
      start_time: "2021-07-08T00:22:28-04:00",
      stop_time: "2021-07-08T00:22:29-04:00",
      input_octets: 10000,
      output_octets: 100000,
    };
    wrapper.setState({
      activeSessions: [activeSession],
      pastSessions: [pastSession],
    });
    const spyFn = jest.fn();
    const status = wrapper.instance();
    status.props.cookies.set("default_mustLogin", false, {
      path: "/",
      maxAge: 60,
    });
    status.loginFormRef.current = {submit: spyFn};
    await tick();

    expect(spyFn.mock.calls.length).toBe(0);
    expect(setLoading.mock.calls).toEqual([[true], [false]]);
    // ensure sessions are loaded too
    expect(Status.prototype.getUserActiveRadiusSessions.mock.calls.length).toBe(
      1,
    );
    expect(Status.prototype.getUserPastRadiusSessions.mock.calls.length).toBe(
      1,
    );
  });

  it("should not perform captive portal login again (sync auth), if captive portal rejected", async () => {
    // The captive portal login was rejected, the captive portal returned with
    // "macaddr=AA:BB:CC:DD:EE:FF&reply=Rejected"
    validateToken.mockReturnValue(true);
    props = createTestProps({
      captivePortalSyncAuth: true,
      location: {
        search: "macaddr=AA:BB:CC:DD:EE:FF&reply=Rejected",
      },
      userData: responseData,
    });
    jest.spyOn(Status.prototype, "getUserActiveRadiusSessions");
    jest.spyOn(Status.prototype, "getUserPastRadiusSessions");
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
    });
    wrapper.setProps({
      cookies: new Cookies(),
    });
    const pastSession = {
      session_id: 2,
      start_time: "2021-07-08T00:22:28-04:00",
      stop_time: "2021-07-08T00:22:29-04:00",
      input_octets: 10000,
      output_octets: 100000,
    };
    wrapper.setState({
      // The captive portal login was rejected earlier, there'll be no active sessions
      activeSessions: [],
      pastSessions: [pastSession],
    });
    const spyFn = jest.fn();
    const status = wrapper.instance();
    status.props.cookies.set("default_mustLogin", false, {
      path: "/",
      maxAge: 60,
    });
    status.loginFormRef.current = {submit: spyFn};
    await tick();

    expect(spyFn.mock.calls.length).toBe(0);
    expect(setLoading.mock.calls).toEqual([[true], [false]]);
    // ensure sessions are loaded too
    expect(Status.prototype.getUserActiveRadiusSessions.mock.calls.length).toBe(
      1,
    );
    expect(Status.prototype.getUserPastRadiusSessions.mock.calls.length).toBe(
      1,
    );
  });

  it("should perform captive portal login (sync auth), if user is just authenticated", async () => {
    validateToken.mockReturnValue(true);
    props = createTestProps();
    props.captivePortalSyncAuth = true;
    props.location.search = "";
    props.userData = {...responseData, mustLogin: true};
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
    });
    const loginFormSubmit = jest.fn();
    const status = wrapper.instance();
    status.loginFormRef.current = {submit: loginFormSubmit};
    status.loginIframeRef.current = {submit: jest.fn()};
    const setUserDataMock = status.props.setUserData.mock;
    const handleLoginMock = jest.spyOn(status, "handleLogin");
    await tick();
    expect(handleLoginMock).toHaveBeenCalledTimes(0);
    expect(loginFormSubmit.mock.calls.length).toBe(1);

    // userData not set yet
    expect(setUserDataMock.calls.pop()).toEqual(undefined);
    expect(loginFormSubmit.mock.calls.length).toBe(1);
    expect(status.props.cookies.get("default_mustLogin")).toBe(false);
    expect(localStorage.getItem("default_mustLogin")).toBe("false");

    // Reloading page will call handleLogin
    status.componentDidMount();
    await tick();
    expect(handleLoginMock).toHaveBeenCalledTimes(1);
    expect(setUserDataMock.calls.pop()).toEqual(undefined);

    // localStorage is cleared after redirect loop is prevented
    expect(localStorage.getItem("default_mustLogin")).toBe(null);
  });

  it("should fallback to localStorage if cookies are not available (sync auth)", async () => {
    validateToken.mockReturnValue(true);
    props = createTestProps({
      captivePortalSyncAuth: true,
      location: {
        search: "",
      },
      userData: {...responseData, mustLogin: true},
      cookies: new Cookies({
        get: jest.fn(),
        remove: jest.fn(),
        set: jest.fn(),
      }),
    });
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
    });
    const loginFormSubmit = jest.fn();
    const status = wrapper.instance();
    status.loginFormRef.current = {submit: loginFormSubmit};
    status.loginIframeRef.current = {submit: jest.fn()};
    const setUserDataMock = status.props.setUserData.mock;
    const handleLoginMock = jest.spyOn(status, "handleLogin");
    await tick();
    expect(handleLoginMock).toHaveBeenCalledTimes(0);
    expect(loginFormSubmit.mock.calls.length).toBe(1);

    // userData not set yet
    expect(setUserDataMock.calls.pop()).toEqual(undefined);
    expect(loginFormSubmit.mock.calls.length).toBe(1);
    expect(localStorage.getItem("default_mustLogin")).toBe("false");

    // Reloading page will call handleLogin
    status.componentDidMount();
    await tick();
    expect(handleLoginMock).toHaveBeenCalledTimes(1);
    expect(setUserDataMock.calls.pop()).toEqual(undefined);

    // localStorage is cleared after redirect loop is prevented
    expect(localStorage.getItem("default_mustLogin")).toBe(null);
  });

  it("should perform captive portal logout (sync auth)", async () => {
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: [
          {
            session_id: 1,
            start_time: "2020-09-08T00:22:28-04:00",
            stop_time: "2020-09-08T00:22:29-04:00",
            input_octets: 100000,
            output_octets: 100000,
          },
        ],
        headers: {},
      }),
    );
    validateToken.mockReturnValue(true);
    props = createTestProps({
      captivePortalSyncAuth: true,
    });
    const logoutFormRef = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      // Assign the form refs before simulating the captive portal return.
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    status.logoutFormRef.current = {submit: logoutFormRef};
    status.logoutIframeRef.current = {submit: jest.fn()};
    jest.spyOn(status, "handleLogout");
    jest.spyOn(status, "handleLogoutIframe");
    wrapper.find(".logout input.button").simulate("click", {});
    expect(status.handleLogout).toHaveBeenCalledTimes(1);
    await tick();
    expect(logoutFormRef.mock.calls.length).toBe(1);
    // mustLogin is set to true in cookie and localStorage to prevent redirect loop
    expect(status.props.cookies.get("default_mustLogout")).toBe(true);
    expect(localStorage.getItem("default_mustLogout")).toBe("true");
    expect(status.props.cookies.get("default_logoutFormSubmitted")).toBe(true);
    expect(localStorage.getItem("default_logoutFormSubmitted")).toBe("true");
    expect(status.props.logout).not.toHaveBeenCalled();
    // Reloading page will clear localStorage
    // (simulate redirecting back from the captive portal)
    status.componentDidMount();
    await tick();
    expect(axios).toHaveBeenCalledTimes(1);
    expect(status.props.logout).toHaveBeenCalled();
    expect(status.props.setUserData).toHaveBeenCalledWith(
      initialState.userData,
    );
    expect(localStorage.getItem("default_mustLogout")).toBe(null);
    expect(localStorage.getItem("default_logoutFormSubmitted")).toBe(null);
    expect(
      status.props.cookies.get("default_logoutFormSubmitted"),
    ).toBeUndefined();
  });

  it.each([
    [false, "owisp-auth-logout-iframe"],
    [true, "_self"],
  ])(
    "targets the logout form at %s for synchronous auth %s",
    (captivePortalSyncAuth, target) => {
      props = createTestProps({captivePortalSyncAuth});
      wrapper = shallow(<Status {...props} />, {
        context: {setLoading: jest.fn()},
        disableLifecycleMethods: true,
      });
      expect(wrapper.find("#cp-logout-form").prop("target")).toBe(target);
    },
  );

  it("test active session table", async () => {
    axios
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [
            {
              session_id: 1,
              start_time: "2020-09-08T00:22:28-04:00",
              stop_time: "2020-09-08T00:22:29-04:00",
              input_octets: 100000,
              output_octets: 100000,
            },
          ],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [
            {
              session_id: 1,
              start_time: "2020-09-08T00:22:28-04:00",
              stop_time: "2020-09-08T00:22:29-04:00",
              input_octets: 100000,
              output_octets: 100000,
            },
          ],
          headers: {},
        }),
      );
    props = createTestProps({userData: responseData});
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
    });
    await tick();
    expect(wrapper.contains(<th>Start time</th>)).toBe(true);
    expect(wrapper.contains(<th>Stop time</th>)).toBe(true);
    expect(wrapper.contains(<th>Duration</th>)).toBe(true);
    expect(wrapper.contains(<th>Device address</th>)).toBe(true);
  });

  it("test passed session table", async () => {
    axios
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [
            {
              session_id: 1,
              start_time: "2020-09-08T00:22:28-04:00",
              stop_time: "2020-09-08T00:22:29-04:00",
              input_octets: 100000,
              output_octets: 100000,
            },
          ],
          headers: {},
        }),
      );
    props = createTestProps({userData: responseData});
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
    });
    await tick();
    expect(wrapper.contains(<th>Start time</th>)).toBe(true);
    expect(wrapper.contains(<th>Stop time</th>)).toBe(true);
    expect(wrapper.contains(<th>Duration</th>)).toBe(true);
    expect(wrapper.contains(<th>Device address</th>)).toBe(true);
  });

  it("test empty session table", async () => {
    axios
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [],
          headers: {},
        }),
      );
    props = createTestProps();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.instance().getUserPastRadiusSessions();
    await tick();
    expect(wrapper.contains(<th>Start time</th>)).toBe(false);
    expect(wrapper.contains(<th>Stop time</th>)).toBe(false);
    expect(wrapper.contains(<th>Duration</th>)).toBe(false);
    expect(wrapper.contains(<th>Device address</th>)).toBe(false);
  });

  it("test interval cleared on componentUnmount", async () => {
    axios
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          data: responseData,
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [
            {
              session_id: 1,
              start_time: "2020-09-08T00:22:28-04:00",
              stop_time: "2020-09-08T00:22:29-04:00",
              input_octets: 100000,
              output_octets: 100000,
            },
          ],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [
            {
              session_id: 1,
              start_time: "2020-09-08T00:22:28-04:00",
              stop_time: "2020-09-08T00:22:29-04:00",
              input_octets: 100000,
              output_octets: 100000,
            },
          ],
          headers: {},
        }),
      );
    props = createTestProps();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    jest.spyOn(window, "clearInterval");
    wrapper.instance().componentDidMount();
    const {intervalId} = wrapper.instance();
    wrapper.instance().componentWillUnmount();
    expect(clearInterval).toHaveBeenCalledWith(intervalId);
  });

  it("should clear usage interval for subscription-only status pages", () => {
    props = createTestProps();
    props.settings.subscriptions = true;
    props.statusPage.radius_usage_enabled = false;
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const usageIntervalId = 123;
    wrapper.instance().usageIntervalId = usageIntervalId;
    jest.spyOn(window, "clearInterval");
    wrapper.instance().componentWillUnmount();
    expect(clearInterval).toHaveBeenCalledWith(usageIntervalId);
  });

  it("test loading spinner", async () => {
    const prop = createTestProps();
    prop.statusPage.links = links;
    prop.isAuthenticated = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    // spinner should not load if no sessions are available
    wrapper.instance().updateSpinner();
    expect(wrapper.find(".loading").length).toEqual(0);
  });

  it("should logout if user is not active", async () => {
    validateToken.mockReturnValue(true);
    const data = {...responseData, is_active: false};
    props = createTestProps(data);
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
    });
    wrapper.setProps({userData: data});
    const handleLogout = jest.spyOn(wrapper.instance(), "handleLogout");
    const setUserDataMock = wrapper.instance().props.setUserData.mock;
    await tick();
    expect(setUserDataMock.calls.length).toBe(1);
    expect(handleLogout).toHaveBeenCalledWith(false);
  });

  it("should toggle logout modal", () => {
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const toggleModal = jest.spyOn(wrapper.instance(), "toggleModal");
    wrapper.setState({rememberMe: true});
    expect(wrapper.instance().state.modalActive).toEqual(false);
    wrapper.find(".logout input.button").simulate("click", {});
    expect(wrapper.instance().state.modalActive).toEqual(true);
    expect(toggleModal).toHaveBeenCalled();
  });

  it("should perform logout for auto-login next time with userAutoLogin true", () => {
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.setState({rememberMe: true});
    const handleLogout = jest.spyOn(wrapper.instance(), "handleLogout");
    wrapper.find(".logout input.button").simulate("click", {});
    const modalWrapper = wrapper.find(Modal).first().shallow();
    modalWrapper
      .find(".modal-buttons button:first-child")
      .simulate("click", {});
    expect(handleLogout).toHaveBeenCalledWith(true);
  });

  it("should perform logout for not auto-login with userAutoLogin false", () => {
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.setState({rememberMe: true});
    const handleLogout = jest.spyOn(wrapper.instance(), "handleLogout");
    wrapper.find(".logout input.button").simulate("click", {});
    const modalWrapper = wrapper.find(Modal).first().shallow();
    modalWrapper.find(".modal-buttons button:last-child").simulate("click", {});
    expect(handleLogout).toHaveBeenCalledWith(false);
  });

  it("should set hasMoreSessions to false if link is not in response headers", async () => {
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: [
          {
            session_id: 1,
            start_time: "2020-09-08T00:22:28-04:00",
            stop_time: "2020-09-08T00:22:29-04:00",
            input_octets: 100000,
            output_octets: 100000,
          },
        ],
        headers: {},
      }),
    );
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.instance().getUserPastRadiusSessions();
    await tick();
    expect(wrapper.instance().state.hasMoreSessions).toEqual(false);
  });

  it("should not perform captive portal login if user password has expired", async () => {
    validateToken.mockReturnValue(true);
    // mock session fetching
    jest.spyOn(Status.prototype, "getUserActiveRadiusSessions");
    jest.spyOn(Status.prototype, "getUserPastRadiusSessions");

    props = createTestProps();
    props.userData = {
      ...responseData,
      is_verified: false,
      password_expired: true,
      mustLogin: true,
    };
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
    });

    // mock loginFormRef
    const spyFn = jest.fn();
    wrapper.instance().loginFormRef.current = {submit: spyFn};
    await tick();

    // ensure captive portal login is not performed
    expect(spyFn.mock.calls.length).toBe(0);
    expect(setLoading.mock.calls.length).toBe(1);

    const mockRef = {submit: jest.fn()};
    wrapper.instance().loginIframeRef.current = {};
    wrapper.instance().loginFormRef.current = mockRef;

    // ensure user is redirected to payment URL
    expect(props.navigate).toHaveBeenCalledWith(
      `/${props.orgSlug}/change-password`,
    );
    // ensure sessions are not fetched
    expect(Status.prototype.getUserActiveRadiusSessions).not.toHaveBeenCalled();
    expect(Status.prototype.getUserPastRadiusSessions).not.toHaveBeenCalled();
    // ensure loading overlay not removed
    expect(setLoading.mock.calls.length).toBe(1);
  });

  it("should initiate bank_card verification", async () => {
    validateToken.mockReturnValue(true);
    // mock session fetching
    jest.spyOn(Status.prototype, "getUserActiveRadiusSessions");
    jest.spyOn(Status.prototype, "getUserPastRadiusSessions");

    props = createTestProps();
    props.userData = {
      ...responseData,
      is_verified: false,
      method: "bank_card",
      payment_url: "https://account.openwisp.io/payment/123",
      mustLogin: true,
    };
    props.location.search = "";
    props.settings.mobile_phone_verification = true;
    props.settings.subscriptions = true;
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
    });

    // mock loginFormRef
    const spyFn = jest.fn();
    const status = wrapper.instance();
    status.loginFormRef.current = {submit: spyFn};
    status.loginIframeRef.current = {submit: jest.fn()};
    const setUserDataMock = status.props.setUserData.mock;
    await tick();

    // userData not set yet
    expect(setUserDataMock.calls.pop()).toEqual(undefined);

    status.handleLoginIframe();

    // ensure captive portal login is performed
    expect(spyFn.mock.calls.length).toBe(1);
    // ensure setUserData is called as expected
    expect(setUserDataMock.calls.pop()).toEqual([
      {...props.userData, mustLogin: false},
    ]);
    expect(setLoading.mock.calls.length).toBe(1);

    // ensure user is redirected to payment URL
    expect(props.navigate).toHaveBeenCalledWith(
      `/${props.orgSlug}/payment/draft`,
    );
    // ensure sessions are not fetched
    expect(Status.prototype.getUserActiveRadiusSessions).not.toHaveBeenCalled();
    expect(Status.prototype.getUserPastRadiusSessions).not.toHaveBeenCalled();
    // ensure loading overlay not removed
    expect(setLoading.mock.calls.length).toBe(1);
  });

  it("should not perform captive page login if payment_requires_internet is false", async () => {
    validateToken.mockReturnValue(true);
    // mock session fetching
    jest.spyOn(Status.prototype, "getUserActiveRadiusSessions");
    jest.spyOn(Status.prototype, "getUserPastRadiusSessions");

    props = createTestProps();
    props.userData = {
      ...responseData,
      is_verified: false,
      method: "bank_card",
      payment_url: "https://account.openwisp.io/payment/123",
      mustLogin: true,
    };
    props.location.search = "";
    props.settings.mobile_phone_verification = true;
    props.settings.subscriptions = true;
    props.settings.payment_requires_internet = false;
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
    });

    // mock loginFormRef
    const spyFn = jest.fn();
    wrapper.instance().loginFormRef.current = {submit: spyFn};
    await tick();

    // ensure captive portal login is not performed
    expect(spyFn.mock.calls.length).toBe(0);
    expect(setLoading.mock.calls.length).toBe(1);

    const mockRef = {submit: jest.fn()};
    wrapper.instance().loginIframeRef.current = {};
    wrapper.instance().loginFormRef.current = mockRef;
    wrapper.instance().handleLoginIframe();

    // ensure user is redirected to payment URL
    expect(props.navigate).toHaveBeenCalledWith(
      `/${props.orgSlug}/payment/process`,
    );
    // ensure sessions are not fetched
    expect(Status.prototype.getUserActiveRadiusSessions).not.toHaveBeenCalled();
    expect(Status.prototype.getUserPastRadiusSessions).not.toHaveBeenCalled();
    // ensure loading overlay not removed
    expect(setLoading.mock.calls.length).toBe(1);
  });

  it("does not use the organization requirement for an offline selected payment", async () => {
    // also verifies that the value reported by the backend takes
    // precedence over the organization configuration
    validateToken.mockReturnValue(true);
    props = createTestProps();
    props.userData = {
      ...responseData,
      is_verified: false,
      method: "bank_card",
      payment_id: "payment-id",
      // the backend reports that the payment gateway does not require internet
      payment_requires_internet: false,
      payment_url: "https://account.openwisp.io/payment/123",
      mustLogin: true,
    };
    props.location.search = "";
    props.settings.mobile_phone_verification = true;
    props.settings.subscriptions = true;
    // the organization configuration requires internet for payments
    props.settings.payment_requires_internet = true;
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
    });
    const submit = jest.fn();
    wrapper.instance().loginFormRef.current = {submit};
    await tick();
    expect(submit).not.toHaveBeenCalled();
    expect(props.navigate).toHaveBeenCalledWith(
      `/${props.orgSlug}/payment/process`,
    );
  });

  it("should redirect to /payment/process if proceedToPayment is true", async () => {
    validateToken.mockReturnValue(true);
    props = createTestProps();
    props.userData = {
      ...responseData,
      is_verified: false,
      method: "bank_card",
      payment_url: "https://account.openwisp.io/payment/123",
      mustLogin: true,
      proceedToPayment: true,
    };
    props.settings.subscriptions = true;
    props.settings.payment_requires_internet = true;
    // Seed a persisted proceedToPayment flag to verify it gets cleared
    // once the redirect to /payment/process happens.
    props.cookies.set("default_proceedToPayment", "true", {
      path: "/",
      maxAge: 60,
    });
    localStorage.setItem("default_proceedToPayment", "true");
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
    });

    const mockRef = {submit: jest.fn()};
    wrapper.instance().loginIframeRef.current = {};
    wrapper.instance().loginFormRef.current = mockRef;
    wrapper.instance().handleLoginIframe();

    // ensure user is redirected to payment URL
    expect(props.navigate).toHaveBeenCalledWith(
      `/${props.orgSlug}/payment/process`,
    );
    // ensure proceedToPayment is set to false
    expect(wrapper.instance().props.setUserData).toHaveBeenCalledWith({
      ...props.userData,
      proceedToPayment: false,
    });
    // Stale flag must be cleared to prevent a redirect loop on the next visit
    expect(props.cookies.get("default_proceedToPayment")).toBeUndefined();
    expect(localStorage.getItem("default_proceedToPayment")).toBeNull();
  });

  it("should redirect an upgrader to /payment/process after captive portal login", async () => {
    validateToken.mockReturnValue(true);
    props = createTestProps();
    props.userData = {
      ...responseData,
      payment_url: "https://account.openwisp.io/payment/123",
      in_upgrade: true,
      mustLogin: true,
      proceedToPayment: true,
    };
    props.settings.subscriptions = true;
    props.settings.payment_requires_internet = true;
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
    });
    const mockRef = {submit: jest.fn()};
    wrapper.instance().loginIframeRef.current = {};
    wrapper.instance().loginFormRef.current = mockRef;
    wrapper.instance().handleLoginIframe();
    expect(props.navigate).toHaveBeenCalledWith(
      `/${props.orgSlug}/payment/process`,
    );
    expect(props.setUserData).toHaveBeenCalledWith({
      ...props.userData,
      proceedToPayment: false,
    });
  });

  it("should send an upgrader to the draft page when proceedToPayment is false", async () => {
    validateToken.mockReturnValue(true);
    jest.spyOn(Status.prototype, "getUserActiveRadiusSessions");
    jest.spyOn(Status.prototype, "getUserPastRadiusSessions");
    props = createTestProps();
    props.userData = {
      ...responseData,
      in_upgrade: true,
      proceedToPayment: false,
      payment_url: "https://payment.example.com/pay/1",
    };
    props.settings.subscriptions = true;
    props.settings.payment_requires_internet = true;
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
    });
    await tick();
    // in_upgrade without proceedToPayment routes through the draft page,
    // not straight to the payment gateway.
    expect(props.navigate).toHaveBeenCalledWith(
      `/${props.orgSlug}/payment/draft`,
    );
    expect(props.navigate).not.toHaveBeenCalledWith(
      `/${props.orgSlug}/payment/process`,
    );
  });

  it("should not redirect to payment/draft after an upgrade was abandoned via backToStatus", async () => {
    validateToken.mockReturnValue(true);
    jest.spyOn(Status.prototype, "getUserActiveRadiusSessions");
    jest.spyOn(Status.prototype, "getUserPastRadiusSessions");
    props = createTestProps();
    // Simulate userData after PaymentStatus.backToStatus() cleanup
    props.userData = {
      ...responseData,
      in_upgrade: false,
      proceedToPayment: false,
      payment_url: null,
      mustLogin: undefined,
    };
    props.settings.subscriptions = true;
    props.settings.payment_requires_internet = true;
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
    });
    await tick();
    expect(props.navigate).not.toHaveBeenCalledWith(
      `/${props.orgSlug}/payment/draft`,
    );
    expect(props.navigate).not.toHaveBeenCalledWith(
      `/${props.orgSlug}/payment/process`,
    );
  });

  it("should restore proceedToPayment from cookie after a sync-auth page reload", async () => {
    // Synchronous captive portal auth reloads the page on login, wiping the
    // in-memory proceedToPayment flag. It must be restored from the cookie
    // that was persisted before the reload, otherwise the user is not
    // forwarded to /payment/process (see PaymentStatus.paymentProceedHandler).
    validateToken.mockReturnValue(true);
    const cookies = new Cookies();
    cookies.set("default_proceedToPayment", "true", {path: "/", maxAge: 60});
    props = createTestProps({
      captivePortalSyncAuth: true,
      location: {search: ""},
      cookies,
      userData: {
        ...responseData,
        in_upgrade: true,
        mustLogin: false,
      },
    });
    props.settings.payment_requires_internet = true;
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
    });
    await tick();
    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({proceedToPayment: true}),
    );
  });

  it("should logout if mustLogout is true", async () => {
    validateToken.mockReturnValue(true);
    jest.spyOn(Status.prototype, "getUserActiveRadiusSessions");
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: [
          {
            session_id: 1,
            start_time: "2020-09-08T00:22:28-04:00",
            stop_time: "2020-09-08T00:22:29-04:00",
            input_octets: 100000,
            output_octets: 100000,
          },
        ],
        headers: {},
      }),
    );
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({userData: {...responseData, mustLogout: true}});
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    const handleLogout = jest.spyOn(status, "handleLogout");
    const mockRef = {submit: jest.fn()};
    const {setUserData} = status.props;
    status.logoutFormRef = {current: mockRef};
    status.logoutIframeRef = {current: {}};
    status.componentDidMount();
    await tick();
    status.handleLogoutIframe();
    expect(status.state.loggedOut).toBe(true);
    expect(mockRef.submit.mock.calls.length).toBe(1);
    expect(status.repeatLogin).toBe(false);
    expect(handleLogout).toHaveBeenCalledWith(false, undefined);
    expect(status.props.logout).toHaveBeenCalled();
    expect(spyToast.mock.calls.length).toBe(1);
    expect(setLoading.mock.calls).toEqual([[true], [true], [false]]);
    expect(setUserData).toHaveBeenCalledWith(initialState.userData);
    expect(Status.prototype.getUserActiveRadiusSessions.mock.calls.length).toBe(
      1,
    );
  });

  it("should log out of captive portal only and keep the app session when captivePortalLogoutOnly is true", async () => {
    validateToken.mockReturnValue(true);
    jest.spyOn(Status.prototype, "getUserActiveRadiusSessions");
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: [
          {
            session_id: 1,
            start_time: "2020-09-08T00:22:28-04:00",
            stop_time: "2020-09-08T00:22:29-04:00",
            input_octets: 100000,
            output_octets: 100000,
          },
        ],
        headers: {},
      }),
    );
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {
        ...responseData,
        mustLogout: true,
        captivePortalLogoutOnly: true,
      },
    });
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    const mockRef = {submit: jest.fn()};
    const {setUserData} = status.props;
    status.logoutFormRef = {current: mockRef};
    status.logoutIframeRef = {current: {}};
    status.componentDidMount();
    await tick();
    status.handleLogoutIframe();
    await tick();
    // Captive portal session torn down but WLP session preserved
    expect(mockRef.submit).toHaveBeenCalledTimes(1);
    expect(status.props.logout).not.toHaveBeenCalled();
    expect(setUserData).not.toHaveBeenCalledWith(initialState.userData);
    // Transient flags cleared; userData preserved for authentication
    expect(setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        mustLogin: undefined,
        mustLogout: undefined,
        captivePortalLogoutOnly: undefined,
      }),
    );
    expect(status.state.loggedOut).toBe(false);
    expect(spyToast).not.toHaveBeenCalled();
  });

  it("should submit captive portal logout before finishing a synchronous cancellation", async () => {
    validateToken.mockReturnValue(true);
    axios.mockResolvedValueOnce({
      status: 200,
      statusText: "OK",
      data: [{session_id: 1}],
      headers: {},
    });
    props = createTestProps({
      captivePortalSyncAuth: true,
      userData: {
        ...responseData,
        mustLogout: true,
        captivePortalLogoutOnly: true,
      },
    });
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    const logoutForm = {submit: jest.fn()};
    status.logoutFormRef = {current: logoutForm};
    status.logoutIframeRef = {current: {}};
    await status.componentDidMount();
    await tick();
    expect(logoutForm.submit).toHaveBeenCalledTimes(1);
    expect(props.cookies.get("default_logoutFormSubmitted")).toBe(true);
    expect(props.logout).not.toHaveBeenCalled();
    expect(props.setUserData).not.toHaveBeenCalledWith(
      expect.objectContaining({
        mustLogout: undefined,
        captivePortalLogoutOnly: undefined,
      }),
    );
    await status.handleLogoutIframe();
    expect(props.cookies.get("default_logoutFormSubmitted")).toBeUndefined();
    expect(localStorage.getItem("default_logoutFormSubmitted")).toBe(null);
  });

  it("should submit synchronous logout once after payment success requests it", async () => {
    validateToken.mockReturnValue(true);
    axios.mockResolvedValueOnce({
      status: 200,
      statusText: "OK",
      data: [{session_id: 1}],
      headers: {},
    });
    jest.useFakeTimers({legacyFakeTimers: true});
    const cookies = new Cookies();
    ["mustLogout", "repeatLogin"].forEach((flag) => {
      cookies.set(`default_${flag}`, true, {path: "/", maxAge: 60});
      localStorage.setItem(`default_${flag}`, "true");
    });
    props = createTestProps({
      captivePortalSyncAuth: true,
      cookies,
      userData: {...responseData, mustLogout: true, repeatLogin: true},
    });
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    const logoutForm = {submit: jest.fn()};
    const loginForm = {submit: jest.fn()};
    status.logoutFormRef = {current: logoutForm};
    status.logoutIframeRef = {current: {}};
    status.loginFormRef = {current: loginForm};
    await status.componentDidMount();
    await tick();
    expect(logoutForm.submit).toHaveBeenCalledTimes(1);
    expect(cookies.get("default_logoutFormSubmitted")).toBe(true);
    await status.componentDidMount();
    await tick();
    jest.runOnlyPendingTimers();
    await tick();
    expect(logoutForm.submit).toHaveBeenCalledTimes(1);
    expect(loginForm.submit).toHaveBeenCalledTimes(1);
    expect(props.logout).not.toHaveBeenCalled();
    expect(cookies.get("default_logoutFormSubmitted")).toBeUndefined();
  });

  it("should logout if activeSession do not contain current MAC", async () => {
    validateToken.mockReturnValue(true);
    const successToast = jest.spyOn(toast, "success");
    const errorToast = jest.spyOn(toast, "error");
    jest.spyOn(Status.prototype, "getUserActiveRadiusSessions");
    axios
      // Active sessions
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [
            {
              session_id: 1,
              start_time: "2020-09-08T00:22:28-04:00",
              stop_time: null,
              input_octets: 100000,
              output_octets: 100000,
              calling_station_id: "4e:ed:11:2b:17:ae",
            },
          ],
          headers: {},
        }),
      )
      // Past sessions
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [],
          headers: {},
        }),
      )
      // Active sessions for axios request triggered by setInterval.
      // (Previously open session is terminated by NAS)
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [],
          headers: {},
        }),
      );
    jest.useFakeTimers({legacyFakeTimers: true});
    props = createTestProps({userData: {...responseData}});
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    const handleLogout = jest.spyOn(status, "handleLogout");
    const mockRef = {submit: jest.fn()};
    status.logoutFormRef = {current: mockRef};
    status.logoutIframeRef = {current: {}};
    status.componentDidMount();
    await tick();
    jest.runOnlyPendingTimers();
    await tick();
    // There are no active session, we don't perform captive portal logout.
    // We only need to logout the user from WLP.
    expect(mockRef.submit.mock.calls.length).toBe(0);
    expect(status.repeatLogin).toBe(false);
    expect(handleLogout).toHaveBeenCalledWith(
      true,
      false,
      "error",
      "INACTIVE_SESSION_LOGOUT",
    );
    expect(successToast).not.toHaveBeenCalled();
    expect(errorToast).toHaveBeenCalledWith("INACTIVE_SESSION_LOGOUT");
    // This allows user to perform quick login.
    expect(localStorage).toEqual({userAutoLogin: "true"});
  });

  it("should not logout in internetMode with zero active sessions", async () => {
    validateToken.mockReturnValue(true);
    const successToast = jest.spyOn(toast, "success");
    const errorToast = jest.spyOn(toast, "error");
    jest.spyOn(Status.prototype, "getUserActiveRadiusSessions");
    axios
      // Active sessions
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [],
          headers: {},
        }),
      )
      // Past sessions
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [],
          headers: {},
        }),
      )
      // Active sessions for axios request triggered by setInterval.
      // (Previously open session is terminated by NAS)
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [],
          headers: {},
        }),
      );
    jest.useFakeTimers({legacyFakeTimers: true});
    props = createTestProps({userData: {...responseData}, internetMode: true});
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    const handleLogout = jest.spyOn(status, "handleLogout");
    const mockRef = {submit: jest.fn()};
    status.logoutFormRef = {current: mockRef};
    status.logoutIframeRef = {current: {}};
    status.componentDidMount();
    await tick();
    jest.runOnlyPendingTimers();
    await tick();
    expect(handleLogout).not.toHaveBeenCalled();
    expect(successToast).not.toHaveBeenCalled();
    expect(errorToast).not.toHaveBeenCalled();
  });

  it("should repeat login if mustLogout and repeatLogin are true", async () => {
    validateToken.mockReturnValue(true);
    jest.spyOn(Status.prototype, "getUserActiveRadiusSessions");
    axios
      // Active session
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [
            {
              session_id: 1,
              start_time: "2020-09-08T00:22:28-04:00",
              stop_time: "2020-09-08T00:22:29-04:00",
              input_octets: 100000,
              output_octets: 100000,
            },
          ],
          headers: {},
        }),
      )
      // Past session
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [],
          headers: {},
        }),
      )
      // Active session from setInterval
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [
            {
              session_id: 1,
              start_time: "2020-09-08T00:22:28-04:00",
              stop_time: "2020-09-08T00:22:29-04:00",
              input_octets: 100000,
              output_octets: 100000,
            },
          ],
          headers: {},
        }),
      );
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {...responseData, mustLogout: true, repeatLogin: true},
    });
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    const handleLogout = jest.spyOn(status, "handleLogout");
    const mockRef = {submit: jest.fn()};
    const loginForm = {submit: jest.fn()};
    const {setUserData} = status.props;
    status.logoutFormRef = {current: mockRef};
    status.logoutIframeRef = {current: {}};
    status.loginFormRef = {current: loginForm};
    status.componentDidMount();
    jest.useFakeTimers({legacyFakeTimers: true});
    const componentDidMount = jest.spyOn(status, "componentDidMount");
    await tick();
    expect(status.repeatLogin).toBe(true);
    await status.handleLogoutIframe();
    jest.runOnlyPendingTimers();
    expect(status.state.loggedOut).toBe(false);
    expect(status.repeatLogin).toBe(false);
    expect(mockRef.submit.mock.calls.length).toBe(1);
    expect(handleLogout).toHaveBeenCalledWith(false, true);
    expect(loginForm.submit).toHaveBeenCalledTimes(1);
    expect(status.props.logout).not.toHaveBeenCalled();
    expect(setLoading.mock.calls).toEqual([[true], [true], [false]]);
    expect(Status.prototype.getUserActiveRadiusSessions.mock.calls.length).toBe(
      1,
    );
    expect(componentDidMount.mock.calls.length).toBe(0);
    expect(setUserData.mock.calls.length).toBe(1);
    expect(setUserData).toHaveBeenCalledWith({
      ...responseData,
      mustLogout: undefined,
      repeatLogin: undefined,
    });
    expect(spyToast.mock.calls.length).toBe(0);
  });

  it("should set title", () => {
    props = createTestProps();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: false,
    });
    const setTitleMock = wrapper.instance().props.setTitle.mock;
    expect(setTitleMock.calls.pop()).toEqual(["Status", props.orgName]);
  });

  it("should perform call saml_logout_url if logged in via SAML", async () => {
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: [
          {
            session_id: 1,
            start_time: "2020-09-08T00:22:28-04:00",
            stop_time: "2020-09-08T00:22:29-04:00",
            input_octets: 100000,
            output_octets: 100000,
          },
        ],
        headers: {},
      }),
    );

    props = createTestProps();
    props.statusPage.saml_logout_url = "http://test.com/saml/logout";
    props.radius_user_token = undefined;
    localStorage.setItem("default_logout_method", "saml");
    validateToken.mockReturnValue(true);
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.instance().handleSamlLogout = jest.fn();
    const status = wrapper.instance();
    const handleLogout = jest.spyOn(status, "handleLogout");
    const mockRef = {submit: jest.fn()};
    jest.useFakeTimers({legacyFakeTimers: true});
    status.logoutFormRef = {current: mockRef};
    status.logoutIframeRef = {current: {}};
    status.componentDidMount();

    wrapper.find(".logout input.button").simulate("click", {});
    const modalWrapper = wrapper.find(Modal).first().shallow();
    modalWrapper.find(".modal-buttons button:last-child").simulate("click", {});
    expect(handleLogout).toHaveBeenCalledWith(false);
    expect(wrapper.instance().handleSamlLogout.mock.calls.length).toBe(0);
    await tick();
    status.handleLogoutIframe();
    jest.runOnlyPendingTimers();
    expect(wrapper.instance().handleSamlLogout.mock.calls.length).toBe(1);
    expect(wrapper.instance().handleSamlLogout).toHaveBeenCalledWith(
      props.statusPage.saml_logout_url,
    );
    expect(localStorage.getItem("default_logout_method")).toBe(null);
  });

  it("should logout previous gateway session and apply pendingUser when switching users", async () => {
    validateToken.mockReturnValue(true);
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: [
          {
            session_id: "active-123",
            start_time: "2021-07-08T00:22:28-04:00",
            stop_time: null,
            calling_station_id: "4e:ed:11:2b:17:ae",
            input_octets: 100000,
            output_octets: 100000,
          },
        ],
        headers: {},
      }),
    );
    const pendingUser = {
      username: "alice",
      auth_token: "alice_token",
      radius_user_token: "alice_secret",
      useSessionStorage: false,
    };
    const authenticate = jest.fn();
    const prop = createTestProps({
      authenticate,
      userData: {
        ...responseData,
        username: "bob",
        mustLogout: true,
        pendingUser,
      },
    });
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    const logoutMockRef = {submit: jest.fn()};
    const loginMockRef = {submit: jest.fn()};
    status.logoutFormRef = {current: logoutMockRef};
    status.loginFormRef = {current: loginMockRef};
    status.logoutIframeRef = {current: {}};
    jest.useFakeTimers({legacyFakeTimers: true});

    status.componentDidMount();
    await tick();

    // Previous user had active radius session -> gateway logout form submitted
    expect(logoutMockRef.submit).toHaveBeenCalledTimes(1);
    expect(status.state.loggedOut).toBe(true);

    // Gateway logout completes in iframe
    await status.handleLogoutIframe();
    expect(prop.logout).toHaveBeenCalled();

    // Advance wait_after timeout for firewall reloading
    jest.runOnlyPendingTimers();
    await tick();

    // Incoming user is applied and logged in via captive portal
    expect(prop.cookies.get("default_auth_token")).toBe("alice_token");
    expect(authenticate).toHaveBeenCalledWith(true);
    expect(prop.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        username: "alice",
        auth_token: "alice_token",
        mustLogin: true,
      }),
    );
    expect(loginMockRef.submit).toHaveBeenCalledTimes(1);
  });

  it("should immediately apply pendingUser when switching users if no active gateway sessions exist", async () => {
    validateToken.mockReturnValue(true);
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: [],
        headers: {},
      }),
    );
    const pendingUser = {
      username: "alice",
      auth_token: "alice_token",
      radius_user_token: "alice_secret",
      useSessionStorage: true,
    };
    const authenticate = jest.fn();
    const prop = createTestProps({
      authenticate,
      userData: {
        ...responseData,
        username: "bob",
        mustLogout: true,
        pendingUser,
      },
    });
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    const logoutMockRef = {submit: jest.fn()};
    const loginMockRef = {submit: jest.fn()};
    status.logoutFormRef = {current: logoutMockRef};
    status.loginFormRef = {current: loginMockRef};
    status.logoutIframeRef = {current: {}};

    status.componentDidMount();
    await tick();

    // No active sessions -> logoutFormRef.submit is bypassed
    expect(logoutMockRef.submit).not.toHaveBeenCalled();
    expect(prop.logout).toHaveBeenCalled();

    // Pending user is applied immediately
    expect(sessionStorage.getItem("default_auth_token")).toBe("alice_token");
    expect(authenticate).toHaveBeenCalledWith(true);
    expect(prop.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        username: "alice",
        auth_token: "alice_token",
        mustLogin: true,
      }),
    );
    expect(loginMockRef.submit).toHaveBeenCalledTimes(1);
  });

  it("should keep pendingUser resumable if logout unmounts Status", async () => {
    const pendingUser = {
      username: "alice",
      auth_token: "alice_token",
      expiresAt: Date.now() + 60000,
    };
    localStorage.setItem("default_pending_user", JSON.stringify(pendingUser));
    validateToken.mockImplementationOnce(
      async (cookies, orgSlug, setUserData, userData, logout) => {
        logout(cookies, orgSlug);
        return false;
      },
    );
    const prop = createTestProps({
      userData: {...responseData, username: "bob", pendingUser},
    });
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    let recordAtLogout;
    prop.logout.mockImplementation(() => {
      recordAtLogout = JSON.parse(localStorage.getItem("default_pending_user"));
      status.componentWillUnmount();
    });

    status.componentDidMount();
    await tick();

    expect(prop.logout).toHaveBeenCalled();
    expect(recordAtLogout.readyAt).toEqual(expect.any(Number));
    expect(localStorage.getItem("default_pending_user")).not.toBeNull();
    localStorage.removeItem("default_pending_user");
  });

  it("should apply pendingUser when previous user token validation fails", async () => {
    validateToken.mockImplementationOnce(
      async (cookies, orgSlug, setUserData, userData, logout) => {
        if (logout) logout(cookies, orgSlug);
        return false;
      },
    );
    const pendingUser = {
      username: "alice",
      auth_token: "alice_token",
      radius_user_token: "alice_secret",
      useSessionStorage: false,
    };
    const authenticate = jest.fn();
    const prop = createTestProps({
      authenticate,
      userData: {
        ...responseData,
        username: "bob",
        mustLogout: true,
        pendingUser,
      },
    });
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    const loginMockRef = {submit: jest.fn()};
    status.loginFormRef = {current: loginMockRef};

    // When pendingUser is applied, validateToken for alice will succeed
    validateToken.mockReturnValueOnce(true);

    status.componentDidMount();
    await tick();

    expect(prop.logout).toHaveBeenCalled();
    expect(prop.cookies.get("default_auth_token")).toBe("alice_token");
    expect(authenticate).toHaveBeenCalledWith(true);
    expect(prop.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        username: "alice",
        auth_token: "alice_token",
        mustLogin: true,
      }),
    );
    expect(loginMockRef.submit).toHaveBeenCalledTimes(1);
  });

  it("should preserve validated radius_user_token from validateToken when incoming credentials lack password", async () => {
    const validatedData = {
      response_code: "AUTH_TOKEN_VALIDATION_SUCCESSFUL",
      radius_user_token: "validated_password_secret",
      auth_token: "saml_auth_token_xyz",
      username: "saml_user",
      email: "saml@example.com",
      is_active: true,
      is_verified: true,
      method: "saml",
    };
    validateToken.mockImplementationOnce(
      async (cookies, orgSlug, setUserData) => {
        setUserData(validatedData);
        return true;
      },
    );
    const prop = createTestProps({
      userData: {
        username: "saml_user",
        auth_token: "saml_auth_token_xyz",
        radius_user_token: undefined,
        mustLogin: true,
      },
    });
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    const loginMockRef = {submit: jest.fn()};
    status.loginFormRef = {current: loginMockRef};

    status.componentDidMount();
    await tick();

    // Verify status state received the validated radius_user_token as password
    expect(status.state.password).toBe("validated_password_secret");
    expect(loginMockRef.submit).toHaveBeenCalledTimes(1);
  });

  it("should persist pendingUser in localStorage across Status unmount", async () => {
    localStorage.clear();
    validateToken.mockReturnValue(true);
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: [
          {
            session_id: "active-123",
            start_time: "2021-07-08T00:22:28-04:00",
            stop_time: null,
            calling_station_id: "4e:ed:11:2b:17:ae",
            input_octets: 100000,
            output_octets: 100000,
          },
        ],
        headers: {},
      }),
    );
    const pendingUser = {
      username: "alice",
      auth_token: "alice_token",
      radius_user_token: "alice_secret",
      useSessionStorage: false,
    };
    const prop = createTestProps({
      userData: {
        ...responseData,
        username: "bob",
        mustLogout: true,
        pendingUser,
      },
    });
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    const logoutMockRef = {submit: jest.fn()};
    status.logoutFormRef = {current: logoutMockRef};
    status.logoutIframeRef = {current: {}};

    status.componentDidMount();
    await tick();

    // Gateway logout form submitted
    expect(logoutMockRef.submit).toHaveBeenCalledTimes(1);

    // Logout completes in iframe
    await status.handleLogoutIframe();

    // Verify pending_user was persisted in localStorage for survival across unmount
    const storedPending = localStorage.getItem("default_pending_user");
    expect(storedPending).not.toBeNull();
    const parsedPending = JSON.parse(storedPending);
    expect(parsedPending.username).toBe("alice");
    expect(parsedPending.auth_token).toBe("alice_token");

    // Simulate Status unmounting (as route changes to /login when isAuthenticated becomes false)
    wrapper.unmount();
    expect(status.isComponentMounted).toBe(false);

    // Storage still contains pending user after Status unmount
    expect(localStorage.getItem("default_pending_user")).not.toBeNull();
    localStorage.removeItem("default_pending_user");
  });

  it("should discard expired pendingUser from localStorage during initStatus", async () => {
    localStorage.clear();
    const expiredUser = {
      username: "alice",
      auth_token: "alice_token",
      expiresAt: Date.now() - 10000,
    };
    localStorage.setItem("default_pending_user", JSON.stringify(expiredUser));
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    await status.initStatus();

    expect(localStorage.getItem("default_pending_user")).toBeNull();
    expect(status.pendingUser).toBeNull();
  });

  it("should reset user data and turn off loading when applyPendingUser receives an expired pendingUser", async () => {
    localStorage.clear();
    const expiredUser = {
      username: "alice",
      auth_token: "alice_token",
      expiresAt: Date.now() - 10000,
    };
    localStorage.setItem("default_pending_user", JSON.stringify(expiredUser));
    const setLoading = jest.fn();
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    status.pendingUser = expiredUser;
    prop.setUserData.mockClear();

    await status.applyPendingUser(expiredUser);

    expect(localStorage.getItem("default_pending_user")).toBeNull();
    expect(status.pendingUser).toBeNull();
    expect(prop.setUserData).toHaveBeenCalledWith(initialState.userData);
    expect(setLoading).toHaveBeenCalledWith(false);
  });
  it("should clear old auth cookies and sessionStorage when applyPendingUser applies new user", async () => {
    localStorage.clear();
    sessionStorage.clear();
    sessionStorage.setItem("default_auth_token", "old_session_token");
    const pendingUser = {
      username: "alice",
      auth_token: "alice_token",
      useSessionStorage: false,
    };
    const prop = createTestProps();
    prop.cookies.remove = jest.fn();
    prop.cookies.set = jest.fn();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    status.initStatus = jest.fn();

    await status.applyPendingUser(pendingUser);

    expect(sessionStorage.getItem("default_auth_token")).toBeNull();
    expect(prop.cookies.remove).toHaveBeenCalledWith("default_auth_token", {
      path: "/",
    });
    expect(prop.cookies.remove).toHaveBeenCalledWith("default_username", {
      path: "/",
    });
    expect(prop.cookies.set).toHaveBeenCalledWith(
      "default_auth_token",
      "alice_token",
      {path: "/"},
    );
  });

  it("should safely clear corrupt JSON pendingUser from localStorage in initStatus and warn", async () => {
    localStorage.setItem("default_pending_user", "{invalid-json");
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    await status.initStatus();

    expect(localStorage.getItem("default_pending_user")).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(
      "Failed to parse pending user from storage",
    );
    warnSpy.mockRestore();
  });

  it("should preserve pendingUser and not proceed with logout if active RADIUS session lookup fails", async () => {
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    status.pendingUser = {username: "alice", auth_token: "alice_token"};
    status.getUserActiveRadiusSessions = jest.fn().mockResolvedValue(false);

    await status.handleLogout(false);

    expect(status.pendingUser).toEqual({
      username: "alice",
      auth_token: "alice_token",
    });
    expect(prop.logout).not.toHaveBeenCalled();
  });
  it.each([401, 403])(
    "should stop handleLogout after %s session lookup failure with pendingUser without double logout",
    async (statusCode) => {
      const pendingUser = {
        username: "alice",
        auth_token: "alice_token",
        expiresAt: Date.now() + 60000,
      };
      localStorage.setItem("default_pending_user", JSON.stringify(pendingUser));
      const successToastSpy = jest.spyOn(toast, "success");
      try {
        axios.mockImplementationOnce(() =>
          Promise.reject({
            response: {
              status: statusCode,
              data: {
                error: statusCode === 401 ? "Unauthorized" : "Forbidden",
              },
            },
          }),
        );
        const setLoading = jest.fn();
        const prop = createTestProps({
          userData: {...responseData, username: "bob", pendingUser},
        });
        wrapper = shallow(<Status {...prop} />, {
          context: {setLoading},
          disableLifecycleMethods: true,
        });
        const status = wrapper.instance();
        status.pendingUser = pendingUser;

        await status.handleLogout(false);

        expect(prop.logout).toHaveBeenCalledTimes(1);
        expect(prop.logout).toHaveBeenCalledWith(
          expect.any(Cookies),
          "default",
        );
        expect(successToastSpy).not.toHaveBeenCalled();
        expect(setLoading).toHaveBeenLastCalledWith(false);
        expect(localStorage.getItem("default_pending_user")).toBeNull();
        expect(status.pendingUser).toBeNull();
      } finally {
        successToastSpy.mockRestore();
        localStorage.removeItem("default_pending_user");
      }
    },
  );
  it("should restore logout_method into localStorage if present on newUser", async () => {
    localStorage.clear();
    const pendingUser = {
      username: "alice",
      auth_token: "alice_token",
      logout_method: "saml",
    };
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    status.initStatus = jest.fn();

    await status.applyPendingUser(pendingUser);

    expect(localStorage.getItem("default_logout_method")).toBe("saml");
  });
  it("should render small table row and it should contain logout if logout_by_session is enabled", () => {
    const prop = createTestProps();
    prop.captivePortalLogoutForm.logout_by_session = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: false,
    });
    const handleSessionLogout = jest.spyOn(
      wrapper.instance(),
      "handleSessionLogout",
    );
    const TableRowWrapper = shallow(
      wrapper.instance().getSmallTableRow(
        {
          session_id: 1,
          start_time: new Date(),
          stop_time: null, // needed for logout button
          input_octets: 100000,
          output_octets: 100000,
        },
        wrapper.instance().getSessionInfo(),
      ),
    );
    expect(TableRowWrapper.contains(<th>Start time:</th>)).toBe(true);
    expect(TableRowWrapper.contains(<th>Stop time:</th>)).toBe(true);
    expect(TableRowWrapper.contains(<td>session is active</td>)).toBe(true);
    expect(TableRowWrapper.contains(<th>Duration:</th>)).toBe(true);
    expect(TableRowWrapper.contains(<th>Download:</th>)).toBe(true);
    expect(TableRowWrapper.contains(<th>Upload:</th>)).toBe(true);
    expect(TableRowWrapper.contains(<th>Device address:</th>)).toBe(true);
    TableRowWrapper.find(".button").simulate("click");
    expect(handleSessionLogout.mock.calls.length).toBe(1);
  });

  it("should execute getSmallTable correctly", () => {
    const prop = createTestProps();
    const activeSession = {
      session_id: 1,
      start_time: "2021-07-08T00:22:28-04:00",
      stop_time: null,
      input_octets: 0,
      output_octets: 0,
    };
    const pastSession = {
      session_id: 2,
      start_time: "2021-07-08T00:22:28-04:00",
      stop_time: "2021-07-08T00:22:29-04:00",
      input_octets: 10000,
      output_octets: 100000,
    };
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: false,
    });
    wrapper.setState({
      activeSessions: [activeSession],
      pastSessions: [pastSession],
    });
    const getSmallTableRow = jest.spyOn(wrapper.instance(), "getSmallTableRow");
    const getSmallTableWrapper = shallow(
      wrapper.instance().getSmallTable(wrapper.instance().getSessionInfo()),
    );
    expect(getSmallTableRow.mock.calls.length).toBe(2);
    expect(getSmallTableRow.mock.calls.pop()).toEqual([
      pastSession,
      wrapper.instance().getSessionInfo(),
    ]);
    expect(getSmallTableRow.mock.calls.pop()).toEqual([
      activeSession,
      wrapper.instance().getSessionInfo(),
    ]);
    expect(
      getSmallTableWrapper.contains(
        <tr className="active-session" key="1stop_time">
          <th>Stop time:</th>
          <td>session is active</td>
        </tr>,
      ),
    ).toBe(true);
  });
  it("should call finalOperations once after loading userData", async () => {
    validateToken.mockReturnValue(true);
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.instance().componentDidMount();
    await tick();
    const spyFn = jest.fn();
    wrapper.instance().loginIframeRef.current = {submit: spyFn};
    const finalOperationsMock = jest.fn();
    wrapper.instance().finalOperations = finalOperationsMock;
    expect(wrapper.find("iframe").length).toBe(1);
    wrapper.find("iframe").first().simulate("load");
    wrapper.setProps({
      userData: {
        ...responseData,
        mustLogin: true,
      },
    });
    wrapper.instance().componentDidMount();
    await tick();
    expect(wrapper.find("iframe").length).toBe(2);
    wrapper.find("iframe").first().simulate("load");
    expect(finalOperationsMock.mock.calls.length).toEqual(1);
  });
  it("should not get account sessions if user needs verification", async () => {
    validateToken.mockReturnValue(true);
    const prop = createTestProps();
    prop.userData.is_verified = false;
    prop.userData.method = "mobile_phone";
    prop.settings = {mobile_phone_verification: true};
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const getSessionInfo = jest.spyOn(wrapper.instance(), "getSessionInfo");
    const result = await wrapper.instance().finalOperations();
    expect(result).toEqual();
    expect(getSessionInfo).not.toHaveBeenCalled();
  });
  it("should call logout if getUserRadiusSessions is rejected (unauthorized or forbidden)", async () => {
    axios.mockImplementationOnce(() =>
      Promise.reject({
        response: {
          status: 401,
          data: {
            error: "Unauthorized",
          },
        },
      }),
    );
    axios.mockImplementationOnce(() =>
      Promise.reject({
        response: {
          status: 403,
          data: {
            error: "Forbidden",
          },
        },
      }),
    );
    validateToken.mockReturnValue(true);
    const prop = createTestProps();
    jest.spyOn(toast, "error");
    jest.spyOn(toast, "dismiss");
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    await wrapper.instance().getUserRadiusSessions();
    expect(prop.logout).toHaveBeenCalledWith(expect.any(Cookies), "default");
    expect(toast.error).toHaveBeenCalledWith("Error occurred!", {
      onOpen: expect.any(Function),
    });
    toast.error.mock.calls.pop()[1].onOpen();
    expect(toast.dismiss).toHaveBeenCalledWith("main_toast_id");
    await wrapper.instance().getUserRadiusSessions();
    expect(prop.logout).toHaveBeenCalledWith(expect.any(Object), "default");
    expect(toast.error).toHaveBeenCalledWith("Error occurred!", {
      onOpen: expect.any(Function),
    });
    toast.error.mock.calls.pop()[1].onOpen();
    expect(toast.dismiss).toHaveBeenCalledWith("main_toast_id");
  });
  it.each([401, 403])(
    "should clear pendingUser without readyAt and unmount safely on getUserRadiusSessions %s",
    async (statusCode) => {
      const pendingUser = {
        username: "alice",
        auth_token: "alice_token",
        expiresAt: Date.now() + 60000,
      };
      localStorage.setItem("default_pending_user", JSON.stringify(pendingUser));
      try {
        axios.mockImplementationOnce(() =>
          Promise.reject({
            response: {
              status: statusCode,
              data: {
                error: statusCode === 401 ? "Unauthorized" : "Forbidden",
              },
            },
          }),
        );
        const prop = createTestProps({
          userData: {...responseData, username: "bob", pendingUser},
        });
        wrapper = shallow(<Status {...prop} />, {
          context: {setLoading: jest.fn()},
          disableLifecycleMethods: true,
        });
        const status = wrapper.instance();
        status.pendingUser = pendingUser;
        let recordAtLogout;
        let pendingUserAtLogout;
        prop.logout.mockImplementation(() => {
          recordAtLogout = localStorage.getItem("default_pending_user");
          pendingUserAtLogout = status.pendingUser;
          status.componentWillUnmount();
        });

        await status.getUserRadiusSessions({is_open: true});

        expect(prop.logout).toHaveBeenCalledWith(
          expect.any(Cookies),
          "default",
        );
        expect(recordAtLogout).toBeNull();
        expect(pendingUserAtLogout).toBeNull();
        expect(localStorage.getItem("default_pending_user")).toBeNull();
        expect(status.pendingUser).toBeNull();
        expect(prop.setUserData).toHaveBeenCalledWith(
          expect.objectContaining({
            username: "bob",
            pendingUser: undefined,
          }),
        );
      } finally {
        localStorage.removeItem("default_pending_user");
      }
    },
  );
  it.each([401, 403])(
    "should clear pendingUser without readyAt and unmount safely on getUserRadiusUsage %s",
    async (statusCode) => {
      const pendingUser = {
        username: "alice",
        auth_token: "alice_token",
        expiresAt: Date.now() + 60000,
      };
      localStorage.setItem("default_pending_user", JSON.stringify(pendingUser));
      try {
        axios.mockImplementationOnce(() =>
          Promise.reject({
            response: {
              status: statusCode,
              data: {
                error: statusCode === 401 ? "Unauthorized" : "Forbidden",
              },
            },
          }),
        );
        const prop = createTestProps({
          userData: {...responseData, username: "bob", pendingUser},
        });
        wrapper = shallow(<Status {...prop} />, {
          context: {setLoading: jest.fn()},
          disableLifecycleMethods: true,
        });
        const status = wrapper.instance();
        status.pendingUser = pendingUser;
        let recordAtLogout;
        let pendingUserAtLogout;
        prop.logout.mockImplementation(() => {
          recordAtLogout = localStorage.getItem("default_pending_user");
          pendingUserAtLogout = status.pendingUser;
          status.componentWillUnmount();
        });

        await status.getUserRadiusUsage();

        expect(prop.logout).toHaveBeenCalledWith(
          expect.any(Cookies),
          "default",
        );
        expect(recordAtLogout).toBeNull();
        expect(pendingUserAtLogout).toBeNull();
        expect(localStorage.getItem("default_pending_user")).toBeNull();
        expect(status.pendingUser).toBeNull();
        expect(prop.setUserData).toHaveBeenCalledWith(
          expect.objectContaining({
            username: "bob",
            pendingUser: undefined,
          }),
        );
      } finally {
        localStorage.removeItem("default_pending_user");
      }
    },
  );
  it.each([401, 403])(
    "should not call setUserData when getUserRadiusUsage returns %s without pendingUser",
    async (statusCode) => {
      localStorage.removeItem("default_pending_user");
      axios.mockImplementationOnce(() =>
        Promise.reject({
          response: {
            status: statusCode,
            data: {
              error: statusCode === 401 ? "Unauthorized" : "Forbidden",
            },
          },
        }),
      );
      const prop = createTestProps();
      wrapper = shallow(<Status {...prop} />, {
        context: {setLoading: jest.fn()},
        disableLifecycleMethods: true,
      });

      await wrapper.instance().getUserRadiusUsage();

      expect(prop.logout).toHaveBeenCalledWith(expect.any(Cookies), "default");
      expect(prop.setUserData).not.toHaveBeenCalled();
    },
  );
  it("should return if repeatLogin is true in handleLogout", async () => {
    validateToken.mockReturnValue(true);
    const prop = createTestProps();
    jest.spyOn(toast, "success");
    // Clear localStorage before test
    localStorage.clear();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const result = await wrapper.instance().handleLogout(true, true);
    expect(localStorage).toEqual({userAutoLogin: "true"});
    expect(prop.setUserData).toHaveBeenCalledWith({
      ...prop.userData,
      mustLogout: undefined,
      repeatLogin: undefined,
    });
    expect(toast.success).not.toHaveBeenCalled();
    expect(result).toBe();
  });
  it("test handleLogout internetMode", async () => {
    validateToken.mockReturnValue(true);
    const session = {
      session_id: 1,
      start_time: "2021-07-08T00:22:28-04:00",
      stop_time: null,
      session_time: 0,
      input_octets: 0,
      output_octets: 0,
      calling_station_id: "00:00:00:00:00:00",
    };
    const mockRef = {submit: jest.fn()};
    // Test user logged in from internet(internetMode)
    const prop = createTestProps({internetMode: true});
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.instance().logoutFormRef = {current: mockRef};
    wrapper
      .instance()
      .setState({sessionsToLogout: [session], activeSessions: [session]});

    wrapper.instance().handleLogout(true, true);
    await tick();
    expect(mockRef.submit).toHaveBeenCalledTimes(0);

    // Test user logged in from WiFi
    prop.internetMode = false;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.instance().logoutFormRef = {current: mockRef};
    wrapper
      .instance()
      .setState({sessionsToLogout: [session], activeSessions: [session]});
    wrapper.instance().handleLogout(true, true);
    await tick();
    expect(mockRef.submit).toHaveBeenCalledTimes(1);
  });
  it("should complete the logout instead of hanging when there are open sessions in internetMode", async () => {
    const setLoading = jest.fn();
    const session = {
      session_id: 1,
      start_time: "2021-07-08T00:22:28-04:00",
      stop_time: null,
      session_time: 0,
      input_octets: 0,
      output_octets: 0,
      calling_station_id: "00:00:00:00:00:00",
    };
    const spyToastSuccess = jest.spyOn(toast, "success");
    props = createTestProps({internetMode: true});
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    wrapper
      .instance()
      .setState({sessionsToLogout: [session], activeSessions: [session]});
    await wrapper.instance().handleLogout(false);
    expect(props.setUserData).toHaveBeenCalledWith(initialState.userData);
    expect(props.logout).toHaveBeenCalledWith(
      props.cookies,
      props.orgSlug,
      false,
    );
    expect(setLoading).toHaveBeenCalledWith(false);
    expect(spyToastSuccess).toHaveBeenCalled();
  });
  it("should not overwrite userAutoLogin during a captive-portal-only logout", async () => {
    // captivePortalLogoutOnly keeps the WLP session alive, so the flag that
    // controls auto-login on the next WLP visit must not be touched by it.
    localStorage.removeItem("userAutoLogin");
    const setLoading = jest.fn();
    props = createTestProps();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    wrapper.instance().captivePortalLogoutOnly = true;
    await wrapper.instance().handleLogout(true);
    expect(localStorage.getItem("userAutoLogin")).toBeNull();
    // The captive-portal-only settle path must still run to completion.
    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({captivePortalLogoutOnly: undefined}),
    );
  });
  it("should not display STATUS_CONTENT and radius usage when logged in internetMode", async () => {
    const prop = createTestProps({
      internetMode: true,
    });
    validateToken.mockReturnValue(true);
    const getUserRadiusUsageSpy = jest.spyOn(
      Status.prototype,
      "getUserRadiusUsage",
    );
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
    });
    await tick();
    expect(getUserRadiusUsageSpy).not.toHaveBeenCalled();
    expect(wrapper).toMatchSnapshot();
  });
  it("should not display status-content when planExhausted is true", () => {
    const prop = createTestProps();
    prop.isAuthenticated = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.instance().setState({planExhausted: true});
    expect(wrapper.find("status-content").length).toEqual(0);
  });
  it("should return if loginIframe is not loaded", async () => {
    validateToken.mockReturnValue(true);
    const prop = createTestProps();
    jest.spyOn(toast, "success");
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const finalOperationsMock = jest.fn();
    wrapper.instance().finalOperations = finalOperationsMock;
    expect(wrapper.instance().handleLoginIframe()).toEqual();
    expect(finalOperationsMock).not.toHaveBeenCalled();
  });
  it("should update screen width", () => {
    validateToken.mockReturnValue(true);
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    window.innerWidth = 1920;
    wrapper.instance().updateScreenWidth();
    expect(wrapper.instance().state.screenWidth).toEqual(1920);
  });
  it("should execute fetchMoreSessions correctly", async () => {
    validateToken.mockReturnValue(true);
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const getUserPastRadiusSessions = jest.spyOn(
      wrapper.instance(),
      "getUserPastRadiusSessions",
    );
    await wrapper.instance().fetchMoreSessions();
    expect(getUserPastRadiusSessions).toHaveBeenCalledWith({page: 2});
    wrapper.instance().setState({currentPage: 10});
    await wrapper.instance().fetchMoreSessions();
    expect(getUserPastRadiusSessions).toHaveBeenCalledWith({page: 11});
  });
  it("should submit logoutForm in iframe on calling handleSessionLogout", async () => {
    validateToken.mockReturnValue(true);
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const mockRef = {submit: jest.fn()};
    wrapper.instance().logoutFormRef = {current: mockRef};
    wrapper
      .instance()
      .handleSessionLogout({start_time: "2021-07-08T00:22:28-04:00"});
    expect(wrapper.instance().state.sessionsToLogout).toEqual([
      {start_time: "2021-07-08T00:22:28-04:00"},
    ]);
    expect(wrapper.instance().state.pastSessions).toEqual([]);
    expect(wrapper.instance().state.activeSessions).toEqual([]);
    expect(wrapper.instance().state.currentPage).toEqual(0);
    expect(wrapper.instance().state.hasMoreSessions).toEqual(true);
    expect(mockRef.submit).toHaveBeenCalledWith();
  });
  it("should call handleSessionLogout if clicked on session row of large table", async () => {
    validateToken.mockReturnValue(true);
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const handleSessionLogout = jest.spyOn(
      wrapper.instance(),
      "handleSessionLogout",
    );
    const session = {
      start_time: "2021-07-08T00:22:28-04:00",
      stop_time: null,
      input_octets: 100000,
      output_octets: 100000,
    };
    const row = wrapper.instance().getLargeTableRow(session, {}, true);
    const inputBtn =
      row.props.children[row.props.children.length - 1].props.children[1];
    expect(inputBtn.props).toEqual({
      type: "button",
      className: "button small session-logout",
      value: "Logout",
      onClick: expect.any(Function),
    });
    inputBtn.props.onClick();
    expect(handleSessionLogout).toHaveBeenCalledWith(session);
  });
  it("should call getSmallTable if screenWidth is less than or equal to 656", () => {
    validateToken.mockReturnValue(true);
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const session = wrapper.instance().getSessionInfo();
    const getLargeTable = jest.spyOn(wrapper.instance(), "getLargeTable");
    const getSmallTable = jest.spyOn(wrapper.instance(), "getSmallTable");
    wrapper.instance().setState({screenWidth: 656});
    wrapper.instance().getTable(session);
    expect(getSmallTable).toHaveBeenCalledWith(session);
    wrapper.instance().setState({screenWidth: 450});
    wrapper.instance().getTable(session);
    expect(getSmallTable).toHaveBeenCalledWith(session);
    wrapper.instance().setState({screenWidth: 720});
    wrapper.instance().getTable(session);
    expect(getLargeTable).toHaveBeenCalledWith(session);
  });
  it("should render additional fields in captivePortalLogoutForm", async () => {
    validateToken.mockReturnValue(true);
    const prop = createTestProps();
    console.error = jest.fn();
    prop.captivePortalLogoutForm.additional_fields = [
      {name: "mac_address", value: "4e:ed:11:2b:17:ae"},
      {name: "nas_ip_address", value: "192.0.2.1"},
    ];
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const additionalField = wrapper.find("input[name='mac_address']");
    expect(additionalField.length).toEqual(1);
    expect(additionalField.key()).toEqual("cp-logout-mac_address");
    expect(additionalField.props()).toEqual({
      name: "mac_address",
      readOnly: true,
      type: "text",
      value: "4e:ed:11:2b:17:ae",
    });
    const nasIpAddressField = wrapper.find("input[name='nas_ip_address']");
    expect(nasIpAddressField.length).toEqual(1);
    expect(nasIpAddressField.key()).toEqual("cp-logout-nas_ip_address");
  });
  it("should clear userData on logout", async () => {
    validateToken.mockReturnValue(true);
    const session = {
      session_id: 1,
      start_time: "2021-07-08T00:22:28-04:00",
      stop_time: null,
      session_time: 0,
      input_octets: 0,
      output_octets: 0,
      calling_station_id: "00:00:00:00:00:00",
    };
    const prop = createTestProps();
    prop.userData.username = "sankalp";
    const mockRef = {submit: jest.fn()};
    wrapper = await shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.instance().logoutFormRef = {current: mockRef};
    wrapper.instance().logoutIframeRef = {current: {}};
    wrapper.instance().setState({
      sessionsToLogout: [session],
      activeSessions: [session],
      loggedOut: true,
    });
    await wrapper.instance().handleLogout(false);
    expect(wrapper.instance().state.loggedOut).toEqual(true);
    expect(mockRef.submit).toHaveBeenCalled(); // calls handleLogoutIframe
    await tick();
    wrapper.instance().handleLogoutIframe();
    expect(prop.setUserData).toHaveBeenCalledWith(initialState.userData);
  });
  it("should not logout user if network error happens while fetching radius sessions", async () => {
    const response = {
      response: {
        status: 408,
        data: {
          error: "Timeout",
        },
      },
    };
    axios.mockImplementationOnce(() => Promise.reject(response));
    validateToken.mockReturnValue(true);
    const prop = createTestProps();
    jest.spyOn(toast, "error");
    jest.spyOn(toast, "dismiss");
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    await wrapper.instance().getUserRadiusSessions();
    expect(prop.logout).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(response, "Error occurred!");
  });
  it("should not concat same past session again", async () => {
    const data = [
      {
        session_id: 1,
        start_time: "2020-09-08T00:22:28-04:00",
        stop_time: "2020-09-08T00:22:29-04:00",
      },
    ];
    axios
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data,
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data,
          headers: {},
        }),
      );
    const prop = createTestProps();
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    await wrapper.instance().getUserPastRadiusSessions();
    expect(wrapper.instance().state.pastSessions).toEqual(data);
    await wrapper.instance().getUserPastRadiusSessions();
    expect(wrapper.instance().state.pastSessions).toEqual(data);
  });
  it("should set loading to false if user is not validated", async () => {
    validateToken.mockReturnValue(false);
    const setLoading = jest.fn();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    await wrapper.instance().componentDidMount();
    await tick();
    expect(setLoading.mock.calls).toEqual([[true], [false]]);
  });
  it("test getUserRadiusUsage method", async () => {
    jest.spyOn(toast, "error");
    jest.spyOn(toast, "dismiss");
    jest.spyOn(global, "setTimeout");
    props = createTestProps();
    props.statusPage.radius_usage_enabled = true;
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    jest.spyOn(wrapper.instance(), "getUserRadiusUsage");

    // Retry when server responds with 500 error
    axios.mockImplementationOnce(() =>
      Promise.reject({
        response: {
          status: 500,
          headers: {},
        },
      }),
    );
    wrapper.instance().getUserRadiusUsage();
    await tick();
    expect(wrapper.instance().state.radiusUsageSpinner).toBe(true);
    // Ensure that the radius usage logic is retried again after
    // 10 seconds if there was a server error
    expect(setTimeout).toHaveBeenCalledWith(
      wrapper.instance().getUserRadiusUsage,
      10000,
    );

    // Only check is present in the response
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: {
          checks: [
            {
              attribute: "Max-Daily-Session",
              op: ":=",
              value: "10800",
              result: 0,
              type: "seconds",
              reset: Math.floor(Date.now() / 1000) + 3600,
            },
          ],
        },
        headers: {},
      }),
    );
    wrapper.instance().getUserRadiusUsage();
    await tick();
    expect(wrapper.instance().state.userChecks.length).toBe(1);
    expect(wrapper.instance().state.showUsageOverview).toBe(true);
    expect(wrapper.find(".usage-reset-info")).toHaveLength(1);

    // A free plan is present in the response
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: {
          plan: {
            id: "d5bc4d5a-0a8c-4e94-8d52-4c54836bd013",
            name: "Free",
            currency: "EUR",
            is_free: true,
            expire: null,
            active: true,
          },
        },
        headers: {},
      }),
    );
    wrapper.instance().getUserRadiusUsage();
    await tick();
    expect(wrapper.instance().state.userPlan.is_free).toBe(true);
    expect(wrapper.instance().state.showUsageOverview).toBe(false);

    // User has exhausted plan quota
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: {
          checks: [
            {
              attribute: "Max-Daily-Session",
              op: ":=",
              value: "10800",
              result: 10800,
              type: "seconds",
            },
          ],
          plan: {
            id: "d5bc4d5a-0a8c-4e94-8d52-4c54836bd013",
            name: "Free",
            currency: "EUR",
            is_free: true,
            expire: null,
            active: true,
          },
        },
        headers: {},
      }),
    );
    wrapper.instance().getUserRadiusUsage();
    await tick();
    expect(props.setPlanExhausted).toHaveBeenCalledTimes(1);
    expect(props.setPlanExhausted).toHaveBeenCalledWith(true);

    // Unauthorized request
    axios.mockImplementationOnce(() =>
      Promise.reject({
        response: {
          status: 401,
          headers: {},
        },
      }),
    );
    wrapper.instance().getUserRadiusUsage();
    await tick();
    expect(toast.error.mock.calls.length).toBe(1);
    toast.error.mock.calls.pop()[1].onOpen();
    expect(toast.dismiss).toHaveBeenCalledWith("main_toast_id");
    expect(wrapper.instance().props.logout.mock.calls.length).toBe(1);
  });
  it.each([
    {checks: [], plan: {name: "Unlimited"}},
    {plan: {name: "Unlimited"}},
    {checks: []},
    {},
    {
      checks: [
        {
          attribute: "Max-Daily-Session",
          value: "10800",
          result: 0,
          type: "seconds",
        },
      ],
    },
  ])(
    "should clear stale usage and quota exhaustion on polling: %j",
    async (data) => {
      const prop = createTestProps({planExhausted: true});
      prop.settings.subscriptions = true;
      prop.statusPage.radius_usage_enabled = true;
      wrapper = shallow(<Status {...prop} />, {
        context: {setLoading: jest.fn()},
        disableLifecycleMethods: true,
      });
      wrapper.setState({
        userChecks: [
          {
            attribute: "Max-Daily-Session",
            value: "10800",
            result: 10800,
            type: "seconds",
            reset: Math.floor(Date.now() / 1000) + 3600,
          },
        ],
        userPlan: {name: "Old bundle", is_free: true},
        warningMessage: "USAGE_LIMIT_EXHAUSTED_TXT",
      });
      axios.mockResolvedValueOnce({data});
      await wrapper.instance().getUserRadiusUsage();
      expect(wrapper.state("userChecks")).toEqual(data.checks || []);
      expect(wrapper.state("userPlan")).toEqual(data.plan || {});
      expect(wrapper.state("warningMessage")).toBeNull();
      expect(prop.setPlanExhausted).toHaveBeenCalledWith(false);
      expect(wrapper.find(".usage-reset-info").exists()).toBe(false);
      expect(wrapper.find(".usage-overview").exists()).toBe(
        Boolean(data.checks?.length || data.plan?.name),
      );
    },
  );
  it("should hide a plan-only overview when subscriptions are disabled", async () => {
    const prop = createTestProps();
    prop.settings.subscriptions = false;
    prop.statusPage.radius_usage_enabled = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    axios.mockResolvedValueOnce({
      data: {checks: [], plan: {name: "Unlimited"}},
    });
    await wrapper.instance().getUserRadiusUsage();
    expect(wrapper.find(".usage-overview").exists()).toBe(false);
  });
  it("should show RADIUS usage when subscriptions are disabled", async () => {
    const prop = createTestProps();
    prop.settings.subscriptions = false;
    prop.statusPage.radius_usage_enabled = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    axios.mockResolvedValueOnce({
      data: {
        checks: [
          {
            attribute: "Max-Daily-Session",
            value: "10800",
            result: 0,
            type: "seconds",
          },
        ],
      },
    });
    await wrapper.instance().getUserRadiusUsage();
    expect(wrapper.find(".usage-overview").exists()).toBe(true);
    expect(wrapper.find(".usage-checks-container").exists()).toBe(true);
    expect(wrapper.find(".usage-overview-subscription").exists()).toBe(false);
  });
  it("should hide plan-only usage in internet mode", () => {
    const prop = createTestProps({internetMode: true});
    prop.settings.subscriptions = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.setState({
      showUsageOverview: true,
      radiusUsageSpinner: false,
      userChecks: [],
      userPlan: {name: "Unlimited"},
    });
    expect(wrapper.find(".usage-overview").exists()).toBe(false);
  });
  it("should show a subscription plan but not checks when RADIUS usage is disabled", async () => {
    const prop = createTestProps({
      statusPage: {
        ...defaultConfig.components.status_page,
        radius_usage_enabled: false,
      },
    });
    prop.settings.subscriptions = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    axios.mockResolvedValueOnce({
      data: {
        checks: [
          {
            attribute: "Max-Daily-Session",
            value: "10800",
            result: 0,
            type: "seconds",
          },
        ],
        plan: {name: "Unlimited"},
      },
    });
    await wrapper.instance().getUserRadiusUsage();
    expect(wrapper.find(".usage-overview").exists()).toBe(true);
    expect(wrapper.find(".usage-overview-subscription").text()).toContain(
      "Unlimited",
    );
    expect(wrapper.find(".usage-checks-container").exists()).toBe(false);
  });
  it("should load the subscription plan when RADIUS usage is disabled", async () => {
    const prop = createTestProps();
    prop.isAuthenticated = true;
    prop.settings.subscriptions = true;
    prop.statusPage.radius_usage_enabled = false;
    validateToken.mockReturnValue(true);
    axios
      .mockResolvedValueOnce({data: [], headers: {}})
      .mockResolvedValueOnce({data: [], headers: {}})
      .mockResolvedValueOnce({data: {checks: [], plan: {name: "Unlimited"}}});
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
    });
    await tick();
    expect(wrapper.find(".usage-overview-subscription").text()).toContain(
      "Unlimited",
    );
    expect(wrapper.find(".usage-checks-container").exists()).toBe(false);
  });
  it("should hide the overview when both subscriptions and usage are disabled", async () => {
    const prop = createTestProps();
    prop.settings.subscriptions = false;
    prop.statusPage.radius_usage_enabled = false;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    axios.mockResolvedValueOnce({
      data: {
        plan: {name: "Unlimited"},
        checks: [
          {
            attribute: "Max-Daily-Session",
            value: "10800",
            result: 0,
            type: "seconds",
          },
        ],
      },
    });
    await wrapper.instance().getUserRadiusUsage();
    expect(wrapper.state("showUsageOverview")).toBe(false);
    expect(wrapper.find(".usage-overview").exists()).toBe(false);
  });
  it("test upgradeUserPlan method handle error", async () => {
    jest.spyOn(toast, "error");
    jest.spyOn(toast, "dismiss");
    axios.mockImplementation(() =>
      Promise.reject({
        response: {
          status: 400,
          statusText: "BAD_REQUEST",
          data: {
            plan_pricing: ["This plan requires billing info."],
          },
        },
      }),
    );
    props = createTestProps();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    jest.spyOn(wrapper.instance(), "upgradeUserPlan");
    wrapper.setState({upgradePlans: [{id: "1"}]});
    await wrapper.instance().upgradeUserPlan({target: {value: 0}});
    expect(toast.error.mock.calls.length).toBe(1);
  });
  it("shows an error for a network failure while upgrading a plan", async () => {
    const error = new Error("Network error");
    jest.spyOn(toast, "error");
    axios.mockRejectedValueOnce(error);
    props = createTestProps();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.setState({upgradePlans: [{id: "1"}]});
    await wrapper.instance().upgradeUserPlan({target: {value: 0}});
    expect(toast.error).toHaveBeenCalledWith(t`ERR_OCCUR`);
    expect(logError).toHaveBeenCalledWith(error, "Error while upgrading plan");
  });
  it("test upgradeUserPlan relays the backend error message on 429 (too many orders)", async () => {
    jest.spyOn(toast, "error");
    axios.mockImplementation(() =>
      Promise.reject({
        response: {
          status: 429,
          statusText: "TOO_MANY_REQUESTS",
          data: {
            detail: "You have reached the maximum number of allowed orders.",
          },
        },
      }),
    );
    props = createTestProps();
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.setState({upgradePlans: [{id: "1"}]});
    await wrapper.instance().upgradeUserPlan({target: {value: 0}});
    expect(toast.error).toHaveBeenCalledWith(
      "You have reached the maximum number of allowed orders.",
    );
  });
  it("test upgradeUserPlan stores in_upgrade from the response", async () => {
    props = createTestProps();
    props.settings.payment_requires_internet = false;
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.setState({upgradePlans: [{id: "1"}]});
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: {
          payment_url: "https://payment.example.com/pay/1",
          payment_return_url:
            "https://wifi.example.com/default/login?n=pay&sid=secret",
          in_upgrade: true,
        },
      }),
    );
    await wrapper.instance().upgradeUserPlan({target: {value: 0}});
    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_url: "https://payment.example.com/pay/1",
        payment_return_url:
          "https://wifi.example.com/default/login?n=pay&sid=secret",
        in_upgrade: true,
        // Token consumed by portal login; must be cleared so a fresh one is fetched
        radius_user_token: undefined,
      }),
    );
    expect(props.navigate).toHaveBeenCalledWith("/default/payment/process");
    // A falsy in_upgrade must survive the assignment untouched
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: {
          payment_url: "https://payment.example.com/pay/1",
          in_upgrade: false,
        },
      }),
    );
    await wrapper.instance().upgradeUserPlan({target: {value: 0}});
    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({in_upgrade: false}),
    );
  });
  it("test upgradeUserPlan redirects to draft when payment_requires_internet", async () => {
    axios.mockImplementation(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: {
          payment_url: "https://payment.example.com/pay/1",
          in_upgrade: true,
        },
      }),
    );
    localStorage.clear();
    props = createTestProps();
    props.settings.payment_requires_internet = true;
    props.captivePortalSyncAuth = true;
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    wrapper.setState({upgradePlans: [{id: "1"}]});
    await wrapper.instance().upgradeUserPlan({target: {value: 0}});
    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_url: "https://payment.example.com/pay/1",
        in_upgrade: true,
      }),
    );
    // Route through draft to enforce portal login before gateway payment
    expect(props.navigate).toHaveBeenCalledWith("/default/payment/draft");
    expect(props.navigate).not.toHaveBeenCalledWith("/default/payment/process");
  });
  it("should hide the usage overview if getUserRadiusUsage returns 404", async () => {
    validateToken.mockReturnValue(true);
    axios.mockImplementation(() =>
      Promise.reject({
        response: {
          status: 404,
          statusText: "404_NOT_FOUND",
          data: "404",
        },
      }),
    );
    const prop = createTestProps();
    prop.statusPage.links = links;
    prop.isAuthenticated = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
    });
    await tick();
    expect(wrapper.find(".usage-overview-loader").exists()).toBe(false);
  });
  it("should hide the usage overview if there are no checks or subscription plan", async () => {
    validateToken.mockReturnValue(true);
    // Responses for getUserRadiusSessions
    axios
      // Response for getUserActiveRadiusSessions
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      // Response for getUserPastRadiusSessions
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      // Response for getUserRadiusUsage
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: {
            checks: [],
          },
          headers: {},
        }),
      );
    const prop = createTestProps();
    prop.statusPage.links = links;
    prop.statusPage.radius_usage_enabled = true;
    prop.isAuthenticated = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
    });
    await tick();
    expect(wrapper.find(".usage-overview").exists()).toBe(false);
  });
  it("should show the subscription plan when there are no usage checks", async () => {
    validateToken.mockReturnValue(true);
    axios
      // Response for getUserActiveRadiusSessions
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      // Response for getUserPastRadiusSessions
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      // Response for getUserRadiusUsage
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: {
            checks: [],
            plan: {name: "1 GB bundle"},
          },
          headers: {},
        }),
      );
    const prop = createTestProps();
    prop.settings.subscriptions = true;
    prop.statusPage.radius_usage_enabled = true;
    prop.isAuthenticated = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
    });
    await tick();
    expect(wrapper.find(".usage-overview").exists()).toBe(true);
    expect(wrapper.find(".usage-overview-subscription").text()).toBe(
      "CURRENT_SUBSCRIPTION_TXT\u00a01 GB bundle",
    );
    expect(wrapper.find(".usage-checks-container").exists()).toBe(false);
  });
  it("should show user's radius usage", async () => {
    validateToken.mockReturnValue(true);
    axios
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: {
            checks: [
              {
                attribute: "Max-Daily-Session",
                op: ":=",
                value: "10800",
                result: 0,
                type: "seconds",
              },
              {
                attribute: "Max-Daily-Session-Traffic",
                op: ":=",
                value: "3000000000",
                result: 0,
                type: "bytes",
              },
            ],
          },
          headers: {},
        }),
      );
    const prop = createTestProps();
    prop.statusPage.links = links;
    prop.statusPage.radius_usage_enabled = true;
    prop.isAuthenticated = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
    });
    await tick();
    expect(wrapper).toMatchSnapshot();
  });
  it("should hide check if check.value is zero", async () => {
    validateToken.mockReturnValue(true);
    axios
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: {
            checks: [
              {
                attribute: "Max-Daily-Session",
                op: ":=",
                value: "10800",
                result: 0,
                type: "seconds",
              },
              {
                attribute: "Max-Daily-Session-Traffic",
                op: ":=",
                value: "0",
                result: 0,
                type: "bytes",
              },
            ],
          },
          headers: {},
        }),
      );
    const prop = createTestProps();
    prop.statusPage.links = links;
    prop.statusPage.radius_usage_enabled = true;
    prop.isAuthenticated = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
    });
    await tick();
    expect(wrapper).toMatchSnapshot();
  });
  it("subscriptions: should hide checks and show upgrade option if all checks have zero value", async () => {
    validateToken.mockReturnValue(true);
    axios
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: {
            checks: [
              {
                attribute: "Max-Daily-Session",
                op: ":=",
                value: "0",
                result: 0,
                type: "seconds",
              },
              {
                attribute: "Max-Daily-Session-Traffic",
                op: ":=",
                value: "0",
                result: 0,
                type: "bytes",
              },
            ],
            plan: {
              name: "Premium",
              currency: "EUR",
              is_free: false,
              expire: null,
              active: true,
            },
          },
          headers: {},
        }),
      );
    const prop = createTestProps();
    prop.settings.subscriptions = true;
    prop.statusPage.links = links;
    prop.statusPage.radius_usage_enabled = true;
    prop.planExhausted = true;
    prop.isAuthenticated = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
    });
    await tick();
    expect(wrapper).toMatchSnapshot();
  });
  it("subscriptions: should show upgrade option when user plan is free", async () => {
    validateToken.mockReturnValue(true);
    jest.spyOn(toast, "success");
    jest.spyOn(toast, "dismiss");
    axios
      // Active Sessions
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      // Past sessions
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: {
            checks: [
              {
                attribute: "Max-Daily-Session",
                op: ":=",
                value: "10800",
                result: 10700,
                type: "seconds",
              },
              {
                attribute: "Max-Daily-Session-Traffic",
                op: ":=",
                value: "3000000000",
                result: 3000000000,
                type: "bytes",
              },
            ],
            plan: {
              name: "Free",
              currency: "EUR",
              is_free: true,
              expire: null,
              active: true,
            },
          },
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [
            {
              plan: "Premium",
              pricing: "per month (0 days)",
              plan_description: "Unlimited time and traffic",
              currency: "EUR",
              price: "1.99",
            },
            {
              plan: "Premium",
              pricing: "per year (0 days)",
              plan_description: "Unlimited time and traffic",
              currency: "EUR",
              price: "9.99",
            },
          ],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: {
            payment_url: "https://account.openwisp.io/payment/123",
          },
          headers: {},
        }),
      );
    const prop = createTestProps();
    prop.statusPage.links = links;
    prop.statusPage.radius_usage_enabled = true;
    prop.isAuthenticated = true;
    prop.planExhausted = true;
    prop.settings.subscriptions = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
    });
    wrapper.setState({showUsageOverview: false});
    await tick();
    expect(wrapper).toMatchSnapshot();
    expect(prop.setPlanExhausted).toHaveBeenCalledTimes(0);
    wrapper.find("#plan-upgrade-btn").simulate("click");
    await tick();
    expect(wrapper).toMatchSnapshot();
    const modalWrapper = wrapper.find(Modal).last().shallow();
    modalWrapper.find("#radio0").simulate("change", {target: {value: "0"}});
    await tick();
    toast.success.mock.calls.pop()[1].onOpen();
    expect(toast.dismiss).toHaveBeenCalledWith("main_toast_id");
    expect(prop.navigate).toHaveBeenCalledWith(
      `/${prop.orgSlug}/payment/draft`,
    );
    expect(wrapper.instance().props.setUserData).toHaveBeenCalledWith({
      ...prop.userData,
      payment_url: "https://account.openwisp.io/payment/123",
    });
  });
  it("subscriptions: should show upgrade option when user plan is exhausted", async () => {
    validateToken.mockReturnValue(true);
    jest.spyOn(toast, "success");
    jest.spyOn(toast, "dismiss");
    axios
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: [],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: {
            checks: [
              {
                attribute: "Max-Daily-Session",
                op: ":=",
                value: "10800",
                result: 10700,
                type: "seconds",
              },
              {
                attribute: "Max-Daily-Session-Traffic",
                op: ":=",
                value: "3000000000",
                result: 3000000000,
                type: "bytes",
              },
            ],
            plan: {
              name: "Premium",
              currency: "EUR",
              is_free: false,
              expire: null,
              active: true,
            },
          },
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          status: 200,
          statusText: "OK",
          data: [
            {
              plan: "Premium",
              pricing: "per month (0 days)",
              plan_description: "Unlimited time and traffic",
              currency: "EUR",
              price: "1.99",
            },
            {
              plan: "Premium",
              pricing: "per year (0 days)",
              plan_description: "Unlimited time and traffic",
              currency: "EUR",
              price: "9.99",
            },
          ],
          headers: {},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          response: {
            status: 200,
            statusText: "OK",
          },
          data: {
            payment_url: "https://account.openwisp.io/payment/123",
          },
          headers: {},
        }),
      );
    const prop = createTestProps();
    prop.statusPage.links = links;
    prop.statusPage.radius_usage_enabled = true;
    prop.isAuthenticated = true;
    prop.planExhausted = true;
    prop.settings.subscriptions = true;
    wrapper = shallow(<Status {...prop} />, {
      context: {setLoading: jest.fn()},
    });
    wrapper.setState({showUsageOverview: false});
    await tick();
    expect(wrapper).toMatchSnapshot();
    expect(prop.setPlanExhausted).toHaveBeenCalledTimes(0);
    wrapper.find("#plan-upgrade-btn").simulate("click");
    await tick();
    expect(wrapper).toMatchSnapshot();
    const modalWrapper = wrapper.find(Modal).last().shallow();
    modalWrapper.find("#radio0").simulate("change", {target: {value: "0"}});
    await tick();
    toast.success.mock.calls.pop()[1].onOpen();
    expect(toast.dismiss).toHaveBeenCalledWith("main_toast_id");
    expect(prop.navigate).toHaveBeenCalledWith(
      `/${prop.orgSlug}/payment/draft`,
    );
    expect(wrapper.instance().props.setUserData).toHaveBeenCalledWith({
      ...prop.userData,
      payment_url: "https://account.openwisp.io/payment/123",
    });
  });
});

describe("<Status /> accounting_swap_octets", () => {
  let props;
  let wrapper;
  const sessionData = {
    session_id: 1,
    start_time: "2020-09-08T00:22:28-04:00",
    stop_time: null,
    input_octets: 2000, // Download: 2 kB
    output_octets: 1000, // Upload: 1 kB
  };

  beforeEach(() => {
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: [sessionData],
        headers: {},
      }),
    );
    props = createTestProps();
  });

  it("should not swap download and upload when accounting_swap_octets is false", async () => {
    props.statusPage.accounting_swap_octets = false;
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
    });
    await wrapper.instance().getUserActiveRadiusSessions();

    const largeTableRow = wrapper
      .instance()
      .getLargeTableRow(
        sessionData,
        wrapper.instance().getSessionInfo().settings,
      );
    const largeTableWrapper = shallow(<div>{largeTableRow}</div>);
    // download is input_octets (2000 => '2 kB'), upload is output_octets (1000 => '1 kB')
    // download is the 4th td (index 3), upload is the 5th (index 4)
    expect(largeTableWrapper.find("td").at(3).text()).toBe("2 kB");
    expect(largeTableWrapper.find("td").at(4).text()).toBe("1 kB");

    const smallTableRow = wrapper
      .instance()
      .getSmallTableRow(sessionData, wrapper.instance().getSessionInfo());
    const smallTableWrapper = shallow(<table>{smallTableRow}</table>);
    const rows = smallTableWrapper.find("tr");
    // download is the 4th row (index 3), upload is the 5th (index 4)
    expect(rows.at(3).find("td").text()).toBe("2 kB");
    expect(rows.at(4).find("td").text()).toBe("1 kB");
  });

  it("should swap download and upload when accounting_swap_octets is true", async () => {
    props.statusPage.accounting_swap_octets = true;
    wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
    });
    await wrapper.instance().getUserActiveRadiusSessions();

    const largeTableRow = wrapper
      .instance()
      .getLargeTableRow(
        sessionData,
        wrapper.instance().getSessionInfo().settings,
      );
    const largeTableWrapper = shallow(<div>{largeTableRow}</div>);
    // download is output_octets (1000 => '1 kB'), upload is input_octets (2000 => '2 kB')
    expect(largeTableWrapper.find("td").at(3).text()).toBe("1 kB");
    expect(largeTableWrapper.find("td").at(4).text()).toBe("2 kB");

    const smallTableRow = wrapper
      .instance()
      .getSmallTableRow(sessionData, wrapper.instance().getSessionInfo());
    const smallTableWrapper = shallow(<table>{smallTableRow}</table>);
    const rows = smallTableWrapper.find("tr");
    // download is the 4th row, upload is the 5th
    expect(rows.at(3).find("td").text()).toBe("1 kB");
    expect(rows.at(4).find("td").text()).toBe("2 kB");
  });
});

describe("<Status /> login continuation", () => {
  const destination = "/default/change-password";
  const mountStatus = async (userProps = {}, propsOverride = {}) => {
    validateToken.mockReturnValue(true);
    axios.mockResolvedValue({status: 200, data: [], headers: {}});
    const props = createTestProps({
      userData: {...responseData, ...userProps},
      location: {search: ""},
      ...propsOverride,
    });
    const wrapper = shallow(<Status {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const status = wrapper.instance();
    status.loginFormRef.current = {submit: jest.fn()};
    return {props, status};
  };
  const startContinuation = (username = "tester") => {
    beginContinuation(`?next=${destination}`, "default");
    bindContinuation("default", username);
  };

  beforeEach(() => {
    Status.contextTypes = {setLoading: PropTypes.func};
    loadTranslation("en", "default");
    startContinuation();
  });

  afterEach(() => {
    sessionStorage.clear();
    window.history.replaceState({}, "", "/");
    axios.mockReset();
    jest.resetAllMocks();
    jest.restoreAllMocks();
  });

  it("follows next once the sync captive portal login returned", async () => {
    const {props, status} = await mountStatus(
      {},
      {captivePortalSyncAuth: true},
    );
    await status.componentDidMount();
    await tick();
    expect(props.navigate).toHaveBeenCalledWith(destination, {replace: true});
    expect(readContinuation("default")).toBeNull();
  });

  it("consumes a payment continuation after synchronous login returns", async () => {
    sessionStorage.clear();
    beginContinuation("?next=/default/payment/process/", "default");
    bindContinuation("default", "tester");
    const {props, status} = await mountStatus(
      {
        in_upgrade: true,
        payment_url: "https://payments.example/process",
        proceedToPayment: true,
      },
      {captivePortalSyncAuth: true},
    );
    props.settings.payment_requires_internet = true;
    await status.componentDidMount();
    await tick();
    expect(props.navigate).toHaveBeenCalledWith("/default/payment/process");
    expect(readContinuation("default")).toBeNull();
  });

  it("drops next when the sync captive portal login failed", async () => {
    const toastError = jest.spyOn(toast, "error");
    window.history.replaceState({}, "", "/default/status?reply=Auth+failed");
    const {props, status} = await mountStatus(
      {},
      {captivePortalSyncAuth: true},
    );
    await status.componentDidMount();
    await tick();
    expect(props.navigate).not.toHaveBeenCalled();
    expect(readContinuation("default")).toBeNull();
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(status.context.setLoading).toHaveBeenLastCalledWith(false);
  });

  it("follows next after a cross-origin captive portal iframe load", async () => {
    const {props, status} = await mountStatus();
    status.loginIframeRef.current = {
      contentWindow: {
        get location() {
          throw new Error("cross-origin");
        },
      },
    };
    status.handleLoginIframe();
    await tick();
    expect(props.navigate).toHaveBeenCalledWith(destination, {replace: true});
    expect(readContinuation("default")).toBeNull();
  });

  it("does not follow next while the phone verification is pending", async () => {
    const {props, status} = await mountStatus({
      is_verified: false,
      method: "mobile_phone",
    });
    props.settings.mobile_phone_verification = true;
    await status.finalOperations();
    expect(props.navigate).not.toHaveBeenCalledWith(
      destination,
      expect.anything(),
    );
    expect(readContinuation("default")).not.toBeNull();
  });

  it("clears next bound to another user without following it", async () => {
    sessionStorage.clear();
    startContinuation("someone-else");
    const {props, status} = await mountStatus();
    await status.finalOperations();
    expect(props.navigate).not.toHaveBeenCalled();
    expect(readContinuation("default")).toBeNull();
  });

  it("consumes logout flags before logging in without a portal session", async () => {
    const {props, status} = await mountStatus({
      mustLogout: true,
      repeatLogin: true,
    });
    props.cookies.set("default_mustLogout", "true", {path: "/"});
    props.cookies.set("default_repeatLogin", "true", {path: "/"});
    localStorage.setItem("default_mustLogout", "true");
    localStorage.setItem("default_repeatLogin", "true");
    await status.handleLogout(false, true);
    expect(status.loginFormRef.current.submit).toHaveBeenCalledTimes(1);
    expect(props.cookies.get("default_mustLogout")).toBeUndefined();
    expect(props.cookies.get("default_repeatLogin")).toBeUndefined();
    expect(localStorage.getItem("default_mustLogout")).toBeNull();
    expect(localStorage.getItem("default_repeatLogin")).toBeNull();
    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        mustLogout: undefined,
        repeatLogin: undefined,
      }),
    );
  });
});
