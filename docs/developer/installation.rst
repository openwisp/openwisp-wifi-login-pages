Developer Installation Instructions
===================================

.. include:: ../partials/developer-docs.rst

The following diagram illustrates the role of the WiFi Login Pages module
within the OpenWISP architecture.

.. figure:: ../images/architecture-v2-wifi-login-pages.png
    :target: ../../_images/architecture-v2-wifi-login-pages.png
    :align: center
    :alt: OpenWISP Architecture: WiFi Login Pages module

    **OpenWISP Architecture: highlighted WiFi Login Pages module**

.. important::

    For an enhanced viewing experience, open the image above in a new
    browser tab.

    Refer to :doc:`/general/architecture` for more information.

.. contents:: **Table of contents**:
    :depth: 1
    :local:

Dependencies
------------

- `NodeJs <https://nodejs.org/en/>`__ >= 20.9.0
- `NPM <https://npmjs.org/>`__ - Node package manager >= 10.1.0
- `yarn <https://yarnpkg.com/>`__ - Yarn package manager >= 1.19.1

Prerequisites
-------------

OpenWISP RADIUS
~~~~~~~~~~~~~~~

OpenWISP WiFi Login Pages is a frontend for :doc:`OpenWISP RADIUS
</radius/index>`. In order to use it, this app needs a running instance of
OpenWISP RADIUS and an organization correctly configured, you can obtain
this by following these steps:

- Follow the instructions :doc:`to install OpenWISP RADIUS for development
  </radius/developer/installation>`.
- After successfully starting the OpenWISP RADIUS server, open a browser
  and visit: ``http://localhost:8000/admin/``, then sign in with the
  credentials of the ``superuser`` we created during the installation of
  ``openwisp-radius``.
- Visit the change page of the organization you want to add to this module
  and note down the following parameters: ``name``, ``slug``, ``uuid`` and
  ``token`` (from the Organization RADIUS Settings).

Installing for Development
--------------------------

Fork the `openwisp-wifi-login-pages repository
<https://github.com/openwisp/openwisp-wifi-login-pages>`_ on GitHub, then
clone your fork. Replace ``YOUR_GITHUB_USERNAME`` with your GitHub
username:

.. code-block:: shell

    git clone git@github.com:YOUR_GITHUB_USERNAME/openwisp-wifi-login-pages.git

Navigate into the cloned repository:

.. code-block:: shell

    cd openwisp-wifi-login-pages

Install the dependencies:

.. code-block:: shell

    yarn install

Launch development server:

.. code-block:: shell

    yarn start

You can access the application at http://localhost:8080/default/login/

Install the Python dependencies used by the test entry point:

.. code-block:: shell

    python -m pip install -r requirements-qa.txt

Run tests with:

.. code-block::

    ./runtests

Pass a unit test file path to run it alone.

To run the test-entry-point checks separately:

.. code-block:: shell

    ./runtests tests/test_ci_entrypoint.py

ES5 Compliance Test
-------------------

Verifies the production webpack build outputs only ES5-compatible
JavaScript for compatibility with old browsers. Not included in the
default test run because it is slow (runs a full production build). It
runs automatically in CI. To run it locally:

.. code-block:: shell

    ./runtests --es5

ESM Support in Jest
-------------------

Some modern Node.js packages use ESM format which can cause Jest tests to
fail with ``SyntaxError: Unexpected token 'export'``. This happens because
Jest doesn't transform ``node_modules`` by default.

To fix this, add ESM packages to Jest's ``transformIgnorePatterns`` in the
``package.json`` file:

.. code-block:: json

    {
      "jest": {
        "transformIgnorePatterns": [
          "node_modules/(?!(package-name|another-package|.*\\.mjs$))"
        ]
      }
    }

Running Automated Browser Tests
-------------------------------

Prerequisites for running browser tests:

1. `Gecko driver <https://github.com/mozilla/geckodriver/releases/>`__
   needs to be installed.
2. Having running instances of openwisp-radius and
   openwisp-wifi-login-pages is required.
3. ``OPENWIPS_RADIUS_PATH`` environment variable is needed to setup/tear
   down the database needed to run the browser tests. This can be set
   using the following command:

   .. code-block:: shell

       export OPENWISP_RADIUS_PATH=<PATH_TO_OPENWISP_RADIUS_DIRECTORY>

4. If a virtual environment is used to run openwisp-radius then this needs
   to be activated before running browser tests.
5. Configuration files of the ``mobile`` and ``sync-auth`` organizations
   are needed before running ``yarn start``. They can be created by
   running:

   .. code-block:: shell

       node browser-test/create-test-organizations.js

6. In the test environment of openwisp-radius, the ``default``
   organization must be present.

After doing all the prerequisites, you need to make sure OpenWISP RADIUS
is running:

.. code-block:: shell

    cd $OPENWISP_RADIUS_PATH
    # enable python virtual environment if needed
    ./manage.py runserver

Then, in another terminal, from the root directory of this repository, you
need to build this app and serve it:

.. code-block:: shell

    yarn build-dev
    yarn start

Then, in another terminal, from the root directory of this repository, you
can finally run the browser based tests:

.. code-block:: shell

    export OPENWISP_RADIUS_PATH=<PATH_TO_OPENWISP_RADIUS_DIRECTORY>
    # enable python virtual environment if needed
    SELENIUM_HEADLESS=1 ./runtests --browser
    # run in GUI mode, useful for debugging test failures
    SELENIUM_HEADLESS=0 ./runtests --browser
