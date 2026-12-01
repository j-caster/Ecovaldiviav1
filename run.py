import logging
import time

from sqlalchemy.exc import OperationalError

from app import create_app
from app.extensions import db
from seed import cargar_datos, cargar_dispositivos

logger = logging.getLogger(__name__)

app = create_app()


def _inicializar():
    """Crear el esquema e inicializar únicamente datos operacionales faltantes."""
    with app.app_context():
        db.create_all()
        cargar_datos()
        cargar_dispositivos()


for intento in range(10):
    try:
        _inicializar()
    except OperationalError:
        if intento == 9:
            raise
        logger.warning("Base de datos no disponible; reintentando en 3 s...")
        time.sleep(3)
    else:
        break

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
