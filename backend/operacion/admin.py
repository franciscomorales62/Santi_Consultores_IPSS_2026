"""H-08: administración de respaldo (Django admin) para faenas, nómina, formatos y cierres."""
from django.contrib import admin

from .models import AsignacionServicio, CierreDiario, Formato, Requisito, Servicio, TareaProgramada, TrabajadorNomina


@admin.register(Servicio)
class ServicioAdmin(admin.ModelAdmin):
    list_display = ('nombre', 'empresa', 'mandante', 'lugar', 'fecha_inicio', 'fecha_termino')
    list_filter = ('empresa',)


@admin.register(TrabajadorNomina)
class TrabajadorAdmin(admin.ModelAdmin):
    list_display = ('nombre', 'rut', 'cargo', 'empresa', 'servicio')
    search_fields = ('nombre', 'rut')


admin.site.register((Formato, Requisito, TareaProgramada, AsignacionServicio, CierreDiario))
