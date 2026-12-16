from django.contrib.auth.decorators import login_required
from django.shortcuts import render
from django.utils.http import urlencode
from django.utils.translation import get_language

from app.plugins import Menu, MountPoint, PluginBase

from .api import TaskImages


class Plugin(PluginBase):
    def main_menu(self):
        return [Menu("Open GCP Editor", self.public_url(""), "fa fa-crosshairs fa-fw")]

    def requires_restart(self):
        # WebODM imports plugin code once per process (importlib caches it), so
        # after installing or upgrading, the new API endpoint only exists once
        # WebODM is restarted. Returning True makes WebODM say so on install.
        return True

    def serve_public_assets(self, request):
        # The editor (HTML, JS, WASM) is only served to signed-in users.
        return request.user.is_authenticated

    def app_mount_points(self):
        @login_required
        def editor(request):
            # The editor follows WebODM's language unless the user picks one in it.
            url = self.versioned_url("index.html")
            url += ("&" if "?" in url else "?") + urlencode({"lang": get_language() or "en"})
            return render(
                request,
                self.template_path("app.html"),
                {"title": "Open GCP Editor", "editor_url": url},
            )

        return [MountPoint("$", editor)]

    def api_mount_points(self):
        return [MountPoint(r"task/(?P<pk>[^/.]+)/images$", TaskImages.as_view())]
