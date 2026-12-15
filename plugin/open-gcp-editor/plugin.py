from django.contrib.auth.decorators import login_required
from django.shortcuts import render

from app.plugins import Menu, MountPoint, PluginBase

from .api import TaskImages


class Plugin(PluginBase):
    def main_menu(self):
        return [Menu("Open GCP Editor", self.public_url(""), "fa fa-crosshairs fa-fw")]

    def serve_public_assets(self, request):
        # The editor (HTML, JS, WASM) is only served to signed-in users.
        return request.user.is_authenticated

    def app_mount_points(self):
        @login_required
        def editor(request):
            return render(
                request,
                self.template_path("app.html"),
                {"title": "Open GCP Editor", "editor_url": self.versioned_url("index.html")},
            )

        return [MountPoint("$", editor)]

    def api_mount_points(self):
        return [MountPoint(r"task/(?P<pk>[^/.]+)/images$", TaskImages.as_view())]
