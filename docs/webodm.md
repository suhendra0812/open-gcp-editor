# WebODM plugin

## Install

1. Download `open-gcp-editor-vX.Y.Z.zip` from the
   [releases](https://github.com/suhendra0812/open-gcp-editor/releases), or
   build it yourself (see [Development](development.md)).
2. Sign in to WebODM as an administrator.
3. Open **Administration → Plugins → Load Plugin (.zip)** and pick the zip.
4. **Restart WebODM.** With the WebODM installer, quit it and start it again;
   with Docker, run `./webodm.sh restart`.
5. **Open GCP Editor** appears in the sidebar.

## Update

Remove the old version first (or use upgrade mode), load the new zip, then
restart WebODM again.

WebODM loads the plugin's Python code once per process, while the web files
are read from disk. Without a restart the new editor appears but the photo
list endpoint does not exist yet, and the editor shows a message asking for a
restart.

Since v0.10.1 every file the editor loads carries the plugin version, so the
browser fetches the new files after an update. When updating from an older
version, clear the browser's site data for WebODM once if new buttons are
missing.

## Photos from a WebODM task

**Use photos from WebODM** only appears when the editor is opened from the
plugin inside WebODM. Projects and tasks come from the WebODM API with the
signed-in user's permissions, and only tasks with photos are listed.

- Photo names come from the plugin endpoint
  `GET /api/plugins/open-gcp-editor/task/<task id>/images`, because WebODM has
  no API that lists a task's photos. Access follows the task's project.
- GPS is read from the first 512 KB of each photo (HTTP Range, 6 photos at a
  time). Thumbnails are made by the WebODM server, and full-resolution photos
  are only downloaded when opened.
- Imported tasks (no original photos on the server) cannot be used; the
  editor says so.
- Loading a task replaces the photos currently in the list.

## Language

The plugin passes WebODM's language to the editor (`?lang=`), and the editor
also reads the WebODM page's language, unless a language was picked in the
editor itself (see [User guide](user-guide.md#language)).
