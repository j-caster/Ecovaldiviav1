from types import SimpleNamespace
from app.extensions import db


class AvisoConvencional(db.Model):
    """Reporte de un punto del catálogo JSON; conserva la ubicación reportada."""
    __tablename__ = "aviso_convencional"
    __table_args__ = (
        db.CheckConstraint("estado IN ('NUEVO', 'ATENDIDO')", name="ck_aviso_conv_estado"),
        db.CheckConstraint("tipo IN ('BASURA_FUERA', 'CONTENEDOR_DANADO', 'MAL_USO', 'CONTENEDOR_LLENO', 'UBICACION_INCORRECTA', 'PUNTO_INEXISTENTE', 'OTRO')", name="ck_aviso_conv_tipo"),
    )
    id = db.Column(db.Integer, primary_key=True)
    punto_convencional_id = db.Column(db.String(36), nullable=False, index=True)
    punto_nombre = db.Column(db.Text, nullable=False)
    punto_direccion = db.Column(db.Text, nullable=False)
    latitud = db.Column(db.Float, nullable=False)
    longitud = db.Column(db.Float, nullable=False)
    tipo = db.Column(db.String(30), nullable=False)
    comentario = db.Column(db.String(140), nullable=False, default="")
    estado = db.Column(db.String(20), nullable=False, default="NUEVO", index=True)
    creado_en = db.Column(db.DateTime, nullable=False, index=True)
    foto = db.Column(db.LargeBinary)
    foto_mime = db.Column(db.String(50))
    origen = "convencional"

    @property
    def punto(self):
        return SimpleNamespace(nombre=self.punto_nombre, direccion=self.punto_direccion)
