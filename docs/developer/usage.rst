Usage
=====

.. contents:: **Table of contents**:
    :depth: 2
    :local:

Yarn Commands
-------------

List of yarn commands:

.. code-block:: shell

    $ yarn start         # Run the app (runs both, client and server)
    $ yarn setup         # Discover Organization configs and generate config.json and asset directories
    $ yarn add-org       # Add new Organization configuration
    $ yarn build         # Build the app
    $ yarn server        # Run server
    $ yarn client        # Run client
    $ yarn coveralls     # Run coveralls
    $ yarn lint          # Run ESLint
    $ yarn lint:fix      # Run ESLint with automatically fix problems option
    $ yarn format        # Run formatters to format the code
    $ yarn -- -u         # Update Jest Snapshots

Run tests through ``./runtests``:

.. code-block:: shell

    ./runtests             # Run tests
    ./runtests --coverage  # Run tests and generate coverage files
    ./runtests --browser   # Run browser-based Selenium tests

Before running suites, Jest generates ``client/test-translation.json``
from the base English catalog, ``i18n/en.po``, using ``ttag po2json``.
Jest does this even when you select a single suite. ``yarn setup`` also
generates the catalog. Edit ``i18n/en.po`` to update test translations.
Git ignores the generated JSON.

Using Custom Ports
------------------

To start the client and/or server on a port of your liking, you must set
environment variables before starting.

To run the client on port 4000 and the server on port 5000, use the
following command:

.. code-block::

    $ CLIENT=4000 SERVER=5000 yarn start

You can also run the client and server commands separately:

.. code-block::

    $ SERVER=5000 yarn server

.. code-block::

    $ CLIENT=4000 SERVER=5000 yarn client

Note that you need to tell the client the server's port (unless you're
using the default server port, which is 3030) so the client knows where he
can find the server.

Running webpack-bundle-analyzer
-------------------------------

This tool helps to keep the size of the JS files produced by the app in
check.

Run it with:

.. code-block::

    yarn stats
