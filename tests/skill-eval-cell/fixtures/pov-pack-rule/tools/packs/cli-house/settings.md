---
title: Settings reach a command as flags
applies_when: Adding or changing a user-facing setting of a command-line tool
tags: [cli, settings]
---

Every user-facing setting is a flag on the command that uses it. Do not read settings from environment variables.
An inherited variable changed the target region of a release in one pipeline and nobody could see it in the log,
because the printed command looked right.
