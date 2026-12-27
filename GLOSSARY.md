# IoT SCADA Domain Glossary

[中文](./GLOSSARY.zh.md)

Core domain vocabulary for the IoT & SCADA platform. Code identifiers, specs, and issues use these canonical terms.

## Identity & Access

**User**:
An individual authenticated account that can sign in to the platform and belong to one or more **Workspaces**.
_Avoid_: Account, person, operator account

**Workspace**:
An isolated operational boundary (such as a single wastewater treatment station or project) that owns its **Members**, devices, SCADA canvases, dashboards, and alerts.
_Avoid_: Tenant, organization, project, space, site

**Member**:
The association linking a **User** to a **Workspace** with a single **Role** inside that **Workspace**.
_Avoid_: Workspace user, participant, collaborator

**Role**:
A fixed permission level (`Owner`, `Editor`, or `Viewer`) assigned to a **Member** within a **Workspace**. Every **Workspace** has exactly one `Owner` at any time, who may transfer ownership to another **Member**; `Editor` manages operational resources (devices, canvases, dashboards, alerts) without workspace administration rights; `Viewer` has read-only access.
_Avoid_: Permission group, access tier, custom role

**Invitation**:
A time-limited shareable link created by a **Workspace** to grant a **User** membership with a pre-assigned **Role** (`Editor` or `Viewer`).
_Avoid_: Invite code, join request, membership token
