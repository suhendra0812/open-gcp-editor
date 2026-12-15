import os

from rest_framework.response import Response

from app.plugins.views import TaskView

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".tif", ".tiff", ".png"}


class TaskImages(TaskView):
    """List the input images of a task (WebODM has no API for this).

    GET /api/plugins/open-gcp-editor/task/<task id>/images
    -> {"task": "<uuid>", "project": <id>, "images": [{"name": ..., "size": ...}]}

    Permissions are those of the task's project (TaskView.get_and_check_task).
    The images themselves are served by WebODM's own
    /api/projects/<p>/tasks/<t>/images/download/<name> and .../thumbnail/<name>.
    """

    def get(self, request, pk=None):
        task = self.get_and_check_task(request, pk)
        images = []
        for name in sorted(task.scan_images()):
            if os.path.splitext(name)[1].lower() not in IMAGE_EXTENSIONS:
                continue
            try:
                size = os.path.getsize(task.get_image_path(name))
            except OSError:
                continue
            images.append({"name": name, "size": size})
        return Response({"task": str(task.id), "project": task.project.id, "images": images})
