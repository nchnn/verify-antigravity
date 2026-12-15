<!--
File: FILE_STRUCTURE.md
Created: 2026-09-12 11:59 PM
Last Modified: 2026-12-15 11:08 PM
-->

# Project Structure

Last Updated: 2026-12-15 11:08 PM

```
verifyAntigravity/
├── .agents/
│   ├── BACKEND-SECURITY-GUARD.md
│   ├── FILE-STRUCTURE-GUARD.md
│   └── PROMPT-REFINEMENT-GUARD.md
├── .env
├── .env.example
├── .gitignore
├── .importlinter
├── .python-version
├── AUDIT_SUMMARY.md
├── FILE_STRUCTURE.md
├── README.md
├── accounts.txt
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── package-lock.json
│   ├── vite.config.js
│   └── src/
│       ├── App.jsx
│       ├── main.jsx
│       ├── components/
│       │   ├── AddAccountModal.jsx
│       │   ├── ChallengeBanner.jsx
│       │   ├── CommandPalette.jsx
│       │   ├── ConsoleDrawer.jsx
│       │   ├── EditAccountModal.jsx
│       │   ├── Sidebar.jsx
│       │   └── ui/
│       │       ├── Button.jsx
│       │       ├── ConfirmModal.jsx
│       │       ├── CopyButton.jsx
│       │       ├── InfoHint.jsx
│       │       ├── Modal.jsx
│       │       ├── SegmentedControl.jsx
│       │       ├── StatusBadge.jsx
│       │       └── Tooltip.jsx
│       ├── lib/
│       │   ├── api.js
│       │   ├── useAppStore.jsx
│       │   └── utils.js
│       ├── pages/
│       │   ├── AuditPage.jsx
│       │   ├── DashboardPage.jsx
│       │   ├── ProfilesPage.jsx
│       │   ├── QueuePage.jsx
│       │   ├── SettingsPage.jsx
│       │   └── TokensPage.jsx
│       └── styles/
│           └── index.css
├── audit/
│   ├── __init__.py
│   └── auditor.py
├── auth/
│   ├── __init__.py
│   ├── challenge_handlers.py
│   ├── cloudcode_client.py
│   ├── db_sync.py
│   ├── dom_helpers.py
│   ├── google_auth.py
│   ├── google_login.py
│   ├── oauth_flow.py
│   ├── phone_verifier.py
│   ├── profile_extractor.py
│   └── token_extractor.py
├── config/
│   ├── __init__.py
│   └── settings.py
├── core/
│   ├── __init__.py
│   ├── account_processor.py
│   ├── browser.py
│   └── power_manager.py
├── domain/
│   ├── __init__.py
│   └── models.py
├── loaders/
│   ├── __init__.py
│   └── account_loader.py
├── main.py
├── pyproject.toml
├── storage/
│   ├── __init__.py
│   └── database.py
├── tests/
│   ├── __init__.py
│   ├── test_verification_suite.py
│   └── test_web_api.py
├── uv.lock
└── web/
    ├── __init__.py
    ├── routes_accounts.py
    ├── routes_audit.py
    ├── routes_profiles.py
    ├── routes_runs.py
    ├── routes_settings.py
    ├── routes_tokens.py
    ├── routes_ws.py
    ├── run_manager.py
    ├── schemas.py
    ├── server.py
    └── static/
        ├── index.html
        └── assets/
            ├── index-DZnvzQn6.css
            └── index-BmsO4Nd4.js
```

---

# History Log

## 2026-12-15

🕑 11:08 PM | 📄🗑️ Deleted File | requirements.txt
🕑 11:08 PM | 📄✨ Created File | uv.lock
🕑 11:08 PM | 📄✨ Created File | pyproject.toml
🕑 11:08 PM | 📄✨ Created File | .python-version

## 2026-12-13

🕑 11:59 PM | 📄🗑️ Deleted File | src/web/static/js/*, src/web/static/css/styles.css (replaced by compiled Vite React bundle in src/web/static/assets/)
🕑 11:59 PM | 📄✨ Created File | frontend/src/pages/{DashboardPage,QueuePage,TokensPage,AuditPage,ProfilesPage,SettingsPage}.jsx
🕑 11:59 PM | 📄✨ Created File | frontend/src/components/{Sidebar,ChallengeBanner,ConsoleDrawer,CommandPalette,AddAccountModal,EditAccountModal}.jsx
🕑 11:59 PM | 📄✨ Created File | frontend/src/components/ui/{Button,ConfirmModal,CopyButton,InfoHint,Modal,SegmentedControl,StatusBadge,Tooltip}.jsx
🕑 11:59 PM | 📄✨ Created File | frontend/src/lib/{api.js,useAppStore.jsx,utils.js}, frontend/src/styles/index.css, frontend/src/{App,main}.jsx
🕑 11:59 PM | 📁✨ Created Folder | frontend/ (with index.html, package.json, package-lock.json, vite.config.js)
🕑 11:34 PM | 📄✨ Created File | .importlinter
🕑 11:34 PM | 📄✨ Created File | auth/cloudcode_client.py
🕑 11:28 PM | 📄✨ Created File | web/routes_ws.py
🕑 11:28 PM | 📄✨ Created File | web/routes_tokens.py
🕑 11:28 PM | 📄✨ Created File | web/routes_settings.py
🕑 11:28 PM | 📄✨ Created File | web/routes_runs.py
🕑 11:28 PM | 📄✨ Created File | web/routes_profiles.py
🕑 11:28 PM | 📄✨ Created File | web/routes_audit.py
🕑 11:28 PM | 📄✨ Created File | web/routes_accounts.py
🕑 11:27 PM | 📄🚚 Moved File | core/database.py → storage/database.py
🕑 11:27 PM | 📄✨ Created File | storage/__init__.py
🕑 11:27 PM | 📁✨ Created Folder | storage
🕑 11:27 PM | 📄✨ Created File | domain/models.py
🕑 11:27 PM | 📄✨ Created File | domain/__init__.py
🕑 11:27 PM | 📁✨ Created Folder | domain
🕑 11:21 PM | 📄✨ Created File | auth/dom_helpers.py
🕑 11:21 PM | 📄✨ Created File | web/static/js/actions.js

## 2026-12-08

🕑 08:15 PM | 📄✨ Created File | core/power_manager.py
🕑 07:45 PM | 📄✨ Created File | tests/test_web_api.py
🕑 07:40 PM | 📄✨ Created File | web/static/js/pages/tokens.js
🕑 07:40 PM | 📄✨ Created File | web/static/js/pages/settings.js
🕑 07:40 PM | 📄✨ Created File | web/static/js/pages/queue.js
🕑 07:40 PM | 📄✨ Created File | web/static/js/pages/profiles.js
🕑 07:40 PM | 📄✨ Created File | web/static/js/pages/dashboard.js
🕑 07:40 PM | 📄✨ Created File | web/static/js/pages/audit.js
🕑 07:40 PM | 📁✨ Created Folder | web/static/js/pages
🕑 07:38 PM | 📄✨ Created File | web/static/js/components/sidebar.js
🕑 07:38 PM | 📄✨ Created File | web/static/js/components/consoleDrawer.js
🕑 07:38 PM | 📄✨ Created File | web/static/js/components/challengeModal.js
🕑 07:38 PM | 📄✨ Created File | web/static/js/components/addAccountModal.js
🕑 07:38 PM | 📁✨ Created Folder | web/static/js/components
🕑 07:35 PM | 📄✨ Created File | web/static/js/utils.js
🕑 07:35 PM | 📄✨ Created File | web/static/js/state.js
🕑 07:35 PM | 📄✨ Created File | web/static/js/app.js
🕑 07:35 PM | 📄✨ Created File | web/static/js/api.js
🕑 07:35 PM | 📁✨ Created Folder | web/static/js
🕑 07:35 PM | 📄✨ Created File | web/static/css/styles.css
🕑 07:35 PM | 📁✨ Created Folder | web/static/css
🕑 07:35 PM | 📄✨ Created File | web/static/index.html
🕑 07:35 PM | 📁✨ Created Folder | web/static
🕑 07:30 PM | 📄✨ Created File | web/server.py
🕑 07:30 PM | 📄✨ Created File | web/schemas.py
🕑 07:30 PM | 📄✨ Created File | web/run_manager.py
🕑 07:30 PM | 📄✨ Created File | web/__init__.py
🕑 07:30 PM | 📁✨ Created Folder | web

## 2026-09-14

🕑 02:18 AM | 📄✏️ Renamed File | HOW_TO_USE.md → README.md

## 2026-09-13

🕑 04:03 AM | 📄✨ Created File | auth/profile_extractor.py
🕑 01:00 AM | 📄✨ Created File | auth/token_extractor.py
🕑 12:12 AM | 📄✨ Created File | AUDIT_SUMMARY.md
🕑 12:01 AM | 📄✨ Created File | HOW_TO_USE.md

## 2026-09-12

🕑 11:59 PM | 📄✨ Created File | FILE_STRUCTURE.md
🕑 11:59 PM | 📄✨ Created File | tests/__init__.py
🕑 11:58 PM | 📄✨ Created File | tests/test_verification_suite.py
🕑 11:58 PM | 📁✨ Created Folder | tests
🕑 11:58 PM | 📄✨ Created File | .env
🕑 11:57 PM | 📄✨ Created File | main.py
🕑 11:56 PM | 📄✨ Created File | auth/google_auth.py
🕑 11:56 PM | 📄✨ Created File | auth/__init__.py
🕑 11:56 PM | 📁✨ Created Folder | auth
🕑 11:56 PM | 📄✨ Created File | core/browser.py
🕑 11:56 PM | 📄✨ Created File | core/__init__.py
🕑 11:56 PM | 📁✨ Created Folder | core
🕑 11:56 PM | 📄✨ Created File | audit/auditor.py
🕑 11:56 PM | 📄✨ Created File | audit/__init__.py
🕑 11:56 PM | 📁✨ Created Folder | audit
🕑 11:56 PM | 📄✨ Created File | loaders/account_loader.py
🕑 11:56 PM | 📄✨ Created File | loaders/__init__.py
🕑 11:56 PM | 📁✨ Created Folder | loaders
🕑 11:56 PM | 📄✨ Created File | config/settings.py
🕑 11:56 PM | 📄✨ Created File | config/__init__.py
🕑 11:56 PM | 📁✨ Created Folder | config
🕑 11:56 PM | 📄✨ Created File | accounts.txt
🕑 11:55 PM | 📄✨ Created File | .env.example
🕑 11:55 PM | 📄✨ Created File | .gitignore
🕑 11:55 PM | 📄✨ Created File | requirements.txt
