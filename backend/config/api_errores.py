"""B-34: un dato mal escrito en la solicitud es un error 400, no una falla del servidor."""
import logging

from django.db import DataError
from rest_framework.exceptions import ParseError, ValidationError
from rest_framework.parsers import JSONParser
from rest_framework.views import exception_handler

registro = logging.getLogger(__name__)


def _dato_invalido(exc):
    """Mensaje para la persona, o None si el error no viene de los datos recibidos.

    Solo se reconocen los mensajes con que Django y PostgreSQL rechazan un valor: cualquier otro ValueError es
    una falla del programa y debe seguir respondiendo 500.
    """
    if isinstance(exc, DataError):
        if getattr(exc.__cause__, 'sqlstate', None) == '22001':
            return 'Un texto supera el largo permitido.'
        return 'Uno de los valores no es válido.'
    if isinstance(exc, (ValueError, TypeError)):
        texto = str(exc)
        if texto.startswith("Field '") and 'expected a number but got' in texto:
            return 'Se esperaba un número en uno de los datos.'
        if 'NUL (0x00)' in texto:
            return 'El texto contiene caracteres no permitidos.'
    return None


def manejar(exc, contexto):
    mensaje = _dato_invalido(exc)
    if mensaje:
        registro.warning('Dato inválido en %s: %s', contexto['request'].path, type(exc).__name__)
        exc = ValidationError({'detail': mensaje})
    return exception_handler(exc, contexto)


class ObjetoJSONParser(JSONParser):
    """Todas las operaciones de la API reciben un objeto JSON, nunca una lista ni un valor suelto."""
    def parse(self, stream, media_type=None, parser_context=None):
        datos = super().parse(stream, media_type, parser_context)
        if not isinstance(datos, dict):
            raise ParseError('Se esperaba un objeto JSON.')
        return datos
