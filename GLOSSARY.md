# IoT SCADA Domain Glossary

[中文](./GLOSSARY.zh.md)

Core domain vocabulary for the IoT & SCADA platform. Code identifiers, specs, and issues use these canonical terms.

## Identity & Access

**User**:
An individual authenticated account that can sign in to the platform and belong to one or more **Workspaces**.
_Avoid_: Account, person, operator account

**Workspace**:
An isolated operational boundary (such as a single wastewater treatment station or project) that owns its **Members**, **Gateways**, **Devices**, SCADA canvases, dashboards, and alerts.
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

## Telemetry & Devices

**Gateway**:
A network-connected edge collection node owned by a **Workspace** that holds connection credentials, reports online status, and bridges one or more field **Devices** to the platform.
_Avoid_: DTU, edge box, collector, broker client, hub

**Device**:
A logical piece of industrial equipment or process unit belonging to a **Gateway** that groups related **Tags**.
_Avoid_: Machine, asset, equipment, controller, sub-device

**Tag**:
A single named, typed data point owned by a **Device** representing either a read-only measurement or a writable control setpoint or switch.
_Avoid_: Point, metric, signal, sensor, variable, attribute

**Telemetry**:
A timestamped sequence of reported values for **Tags** collected over time from a **Gateway**.
_Avoid_: Reading, log, sample, event, time-series record

**Command**:
A tracked write request issued by a **Member** to change a writable **Tag** on a **Device** via its **Gateway**, carrying execution status and acknowledgement.
_Avoid_: Action, RPC, control signal, job, write request

## Visualization

**Canvas**:
A free-coordinate 2D/2.5D industrial process diagram owned by a **Workspace** that can be opened standalone or embedded inside a **Dashboard** **Panel**.
_Avoid_: Screen, scene, diagram, view, page

**Widget**:
An individual visual or interactive element placed on a **Canvas** (such as a tank, pump, fan, valve, pipe fitting, readout badge, or imported SVG symbol) bound to **Tags**.
_Avoid_: Node, shape, component, block, element

**Dashboard**:
A responsive grid-based monitoring board owned by a **Workspace** that combines **Panels** (including embedded **Canvases** and time-series charts).
_Avoid_: Board, screen, report, overview

**Panel**:
A single resizable grid item placed on a **Dashboard** displaying one visualization (such as an embedded **Canvas**, time-series chart, stat card, gauge, or tag table).
_Avoid_: Card, widget, chart box, tile
