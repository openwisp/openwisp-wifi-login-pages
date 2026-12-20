/* eslint-disable prefer-promise-reject-errors */
/* eslint-disable camelcase */
import axios from "axios";
import {shallow} from "enzyme";
import React from "react";
import PropTypes from "prop-types";
import {BrowserRouter as Router} from "react-router-dom";
import {Provider} from "react-redux";
import renderer from "react-test-renderer";
import {toast} from "react-toastify";
import {loadingContextValue} from "../../utils/loading-context";
import getConfig from "../../utils/get-config";
import loadTranslation from "../../utils/load-translation";
import PasswordConfirm from "./password-confirm";
import translation from "../../test-translation.json";
import PasswordToggleIcon from "../../utils/password-toggle";

jest.mock("axios");
jest.mock("../../utils/get-config");
jest.mock("../../utils/load-translation");
const defaultConfig = getConfig("default", true);
const createTestProps = (props) => ({
  language: "en",
  orgSlug: "default",
  orgName: "default name",
  configuration: defaultConfig,
  passwordConfirm: defaultConfig.components.password_reset_confirm_form,
  setTitle: jest.fn(),
  params: {
    uid: "testUid",
    token: "testToken",
  },
  ...props,
});

const getTranslationString = (msgid) => {
  try {
    return translation.translations[""][msgid].msgstr[0];
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err, msgid);
    return msgid;
  }
};

describe("<PasswordConfirm /> rendering with placeholder translation tags", () => {
  const props = createTestProps();
  it("should render translation placeholder correctly", () => {
    const wrapper = shallow(<PasswordConfirm {...props} />);
    expect(wrapper).toMatchSnapshot();
  });
});

describe("<PasswordConfirm /> rendering", () => {
  let props;
  let wrapper;

  beforeEach(() => {
    props = createTestProps();
    loadTranslation("en", "default");
    wrapper = shallow(<PasswordConfirm {...props} />);
  });

  it("should render correctly", () => {
    props = createTestProps();
    const mockedStore = {
      subscribe: () => {},
      dispatch: () => {},
      // needed to render <Contact/>
      getState: () => ({
        organization: {
          configuration: props.configuration,
        },
        language: props.language,
      }),
    };
    const component = renderer
      .create(
        <Provider store={mockedStore}>
          <Router
            future={{v7_startTransition: true, v7_relativeSplatPath: true}}
          >
            <PasswordConfirm {...props} />
          </Router>
        </Provider>,
      )
      .toJSON();
    expect(component).toMatchSnapshot();
  });

  it("should render 2 input fields", () => {
    expect(wrapper.find(".input")).toHaveLength(2);
  });

  it("should render password field correctly", () => {
    expect(wrapper.find(".row.password label").text()).toBe(
      getTranslationString("PWD_LBL"),
    );
    const passwordInput = wrapper.find(".row.password input");
    expect(passwordInput.prop("placeholder")).toBe(
      getTranslationString("PWD_PHOLD"),
    );
    expect(passwordInput.prop("title")).toBe(
      getTranslationString("PWD_PTRN_DESC"),
    );
    expect(passwordInput.prop("type")).toBe("password");
  });

  it("should render password confirm field correctly", () => {
    expect(wrapper.find(".row.password-confirm label").text()).toBe(
      getTranslationString("CONFIRM_PWD_LBL"),
    );
    const confirmInput = wrapper.find(".row.password-confirm input");
    expect(confirmInput.prop("placeholder")).toBe(
      getTranslationString("CONFIRM_PWD_PHOLD"),
    );
    expect(confirmInput.prop("title")).toBe(
      getTranslationString("PWD_PTRN_DESC"),
    );
    expect(confirmInput.prop("type")).toBe("password");
  });
});

describe("<PasswordConfirm /> interactions", () => {
  let props;
  let wrapper;
  let originalError;
  let originalLog;
  let lastConsoleOutuput;

  beforeEach(() => {
    originalError = console.error;
    originalLog = console.log;
    lastConsoleOutuput = null;
    console.error = (...args) => {
      lastConsoleOutuput = args;
    };
    console.log = (...args) => {
      lastConsoleOutuput = args;
    };
    PasswordConfirm.contextTypes = {
      setLoading: PropTypes.func,
      getLoading: PropTypes.func,
    };
    props = createTestProps();
    wrapper = shallow(<PasswordConfirm {...props} />, {
      context: {...loadingContextValue, setLoading: jest.fn()},
    });
  });

  afterEach(() => {
    console.error = originalError;
    console.log = originalLog;
  });

  it("should change state values when handleChange function is invoked", () => {
    wrapper
      .find(".password input")
      .simulate("change", {target: {value: "123456", name: "newPassword1"}});
    expect(wrapper.state("newPassword1")).toEqual("123456");
    wrapper
      .find(".password-confirm input")
      .simulate("change", {target: {value: "123456", name: "newPassword2"}});
    expect(wrapper.state("newPassword2")).toEqual("123456");
  });

  it("should execute handleSubmit correctly when form is submitted", () => {
    axios
      .mockImplementationOnce(() =>
        Promise.reject({response: {data: {detail: "errors"}}}),
      )
      .mockImplementationOnce(() =>
        Promise.reject({
          response: {
            data: {non_field_errors: ["“uid” is not a valid UUID."]},
          },
        }),
      )
      .mockImplementationOnce(() =>
        Promise.reject({
          response: {data: {token: ["Invalid value"]}},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.reject({
          response: {data: {uid: ["Invalid value"]}},
        }),
      )
      .mockImplementationOnce(() =>
        Promise.reject({
          response: {
            data: {new_password1: ["This password is too common."]},
          },
        }),
      )
      .mockImplementationOnce(() =>
        Promise.reject({
          response: {
            data: {new_password2: ["This password is too common."]},
          },
        }),
      )
      .mockImplementationOnce(() => Promise.reject({message: "Network Error"}))
      .mockImplementationOnce(() => Promise.resolve({data: {detail: true}}));
    wrapper.setState({
      newPassword1: "wrong password",
      newPassword2: "wrong password1",
    });
    wrapper.instance().handleSubmit({preventDefault: () => {}});
    expect(wrapper.update().find(".password-confirm div.error")).toHaveLength(
      1,
    );
    wrapper.setState({
      newPassword1: "password",
      newPassword2: "password",
    });
    const spyToastError = jest.spyOn(toast, "error");
    const spyToastSuccess = jest.spyOn(toast, "success");
    return wrapper
      .instance()
      .handleSubmit({preventDefault: () => {}})
      .then(() => {
        expect(wrapper.instance().state.errors.nonField).toEqual("errors");
        expect(wrapper.find(".error.non-field")).toHaveLength(1);
        expect(lastConsoleOutuput).not.toBe(null);
        expect(spyToastError.mock.calls.length).toBe(1);
        expect(spyToastSuccess.mock.calls.length).toBe(0);
        lastConsoleOutuput = null;
      })
      .then(() =>
        wrapper
          .instance()
          .handleSubmit({preventDefault: () => {}})
          .then(() => {
            expect(wrapper.instance().state.errors.nonField).toEqual(
              getTranslationString("INVALID_PWD_RESET_URL"),
            );
            expect(lastConsoleOutuput).toEqual([
              "Status",
              undefined,
              undefined,
              ":",
              getTranslationString("INVALID_PWD_RESET_URL"),
            ]);
            expect(spyToastError.mock.calls.length).toBe(2);
            expect(spyToastSuccess.mock.calls.length).toBe(0);
            lastConsoleOutuput = null;
          }),
      )
      .then(() =>
        wrapper
          .instance()
          .handleSubmit({preventDefault: () => {}})
          .then(() => {
            expect(wrapper.instance().state.errors.nonField).toEqual(
              getTranslationString("INVALID_PWD_RESET_URL"),
            );
            expect(lastConsoleOutuput).not.toBe(null);
            expect(spyToastError.mock.calls.length).toBe(3);
            expect(spyToastSuccess.mock.calls.length).toBe(0);
            lastConsoleOutuput = null;
          }),
      )
      .then(() =>
        wrapper
          .instance()
          .handleSubmit({preventDefault: () => {}})
          .then(() => {
            expect(wrapper.instance().state.errors.nonField).toEqual(
              getTranslationString("INVALID_PWD_RESET_URL"),
            );
            expect(lastConsoleOutuput).not.toBe(null);
            expect(spyToastError.mock.calls.length).toBe(4);
            expect(spyToastSuccess.mock.calls.length).toBe(0);
            lastConsoleOutuput = null;
          }),
      )
      .then(() =>
        wrapper
          .instance()
          .handleSubmit({preventDefault: () => {}})
          .then(() => {
            expect(wrapper.instance().state.errors.nonField).toEqual(
              "This password is too common.",
            );
            expect(lastConsoleOutuput).toEqual([
              "Status",
              undefined,
              undefined,
              ":",
              "This password is too common.",
            ]);
            expect(spyToastError.mock.calls.length).toBe(5);
            expect(spyToastSuccess.mock.calls.length).toBe(0);
            lastConsoleOutuput = null;
          }),
      )
      .then(() =>
        wrapper
          .instance()
          .handleSubmit({preventDefault: () => {}})
          .then(() => {
            expect(wrapper.instance().state.errors.nonField).toEqual(
              "This password is too common.",
            );
            expect(lastConsoleOutuput).not.toBe(null);
            expect(spyToastError.mock.calls.length).toBe(6);
            expect(spyToastSuccess.mock.calls.length).toBe(0);
            lastConsoleOutuput = null;
          }),
      )
      .then(() =>
        wrapper
          .instance()
          .handleSubmit({preventDefault: () => {}})
          .then(() => {
            const {setLoading} = wrapper.instance().context;
            expect(wrapper.instance().state.errors.nonField).toEqual(
              getTranslationString("ERR_OCCUR"),
            );
            expect(setLoading).toHaveBeenLastCalledWith(false);
            expect(spyToastError.mock.calls.length).toBe(7);
            expect(spyToastSuccess.mock.calls.length).toBe(0);
            lastConsoleOutuput = null;
          }),
      )
      .then(() =>
        wrapper
          .instance()
          .handleSubmit({preventDefault: () => {}})
          .then(() => {
            expect(wrapper.instance().state.errors).toEqual({});
            expect(wrapper.instance().state.success).toBe(true);
            expect(wrapper.find(".input.error")).toHaveLength(0);
            expect(wrapper.find(".success")).toHaveLength(1);
            expect(lastConsoleOutuput).toBe(null);
            expect(spyToastError.mock.calls.length).toBe(7);
            expect(spyToastSuccess.mock.calls.length).toBe(1);
            lastConsoleOutuput = null;
          }),
      );
  });
  it("should stop loading and show validation error for issue #1154 payload", () => {
    const message =
      "This password is too short. It must contain at least 8 characters.";
    axios.mockImplementationOnce(() =>
      Promise.reject({
        response: {
          data: {
            new_password2: [message, "This password is too common."],
          },
        },
      }),
    );
    wrapper.setState({
      newPassword1: "123456",
      newPassword2: "123456",
    });
    const {setLoading} = wrapper.instance().context;
    const spyToastError = jest.spyOn(toast, "error");
    spyToastError.mockClear();
    return wrapper
      .instance()
      .handleSubmit({preventDefault: () => {}})
      .then(() => {
        wrapper.update();
        expect(setLoading).toHaveBeenNthCalledWith(1, true);
        expect(setLoading).toHaveBeenLastCalledWith(false);
        expect(setLoading).toHaveBeenCalledTimes(2);
        expect(spyToastError).toHaveBeenCalledWith(message);
        expect(wrapper.instance().state.success).toBe(false);
        expect(wrapper.instance().state.errors.nonField).toEqual(message);
        expect(wrapper.find(".error.non-field .text").text()).toEqual(message);
      });
  });
  it("should set title", () => {
    const setTitleMock = wrapper.instance().props.setTitle.mock;
    expect(setTitleMock.calls.pop()).toEqual(["Reset Password", props.orgName]);
  });
  it("should toggle password icon for both password fields in PasswordToggleIcon", async () => {
    const nodes = wrapper.find(PasswordToggleIcon);
    expect(nodes.length).toEqual(2);
    expect(nodes.at(0).props()).toEqual({
      hidePassword: true,
      inputRef: {current: null},
      isVisible: false,
      parentClassName: "",
      secondInputRef: {current: null},
      toggler: expect.any(Function),
    });
    expect(wrapper.instance().state.hidePassword).toEqual(true);
    nodes.at(0).props().toggler();
    expect(wrapper.instance().state.hidePassword).toEqual(false);
    expect(nodes.at(1).props()).toEqual({
      hidePassword: true,
      inputRef: {current: null},
      isVisible: false,
      parentClassName: "",
      secondInputRef: {current: null},
      toggler: expect.any(Function),
    });
    nodes.at(1).props().toggler();
    expect(wrapper.instance().state.hidePassword).toEqual(false);
  });
});
