"""Avisos convencionales: catálogo local, validación y bandeja compartida."""
import json
import math
import re
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from uuid import UUID

from flask import current_app
from sqlalchemy import case, literal, union_all
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import joinedload
from app.extensions import db
from app.models import AvisoCiudadano, AvisoConvencional
from app.services.aviso_service import TIPOS_AVISO, MAX_COMENTARIO, MAX_FOTO_BYTES

TIPOS_CONVENCIONALES = {**TIPOS_AVISO,
    "CONTENEDOR_LLENO": "Contenedor lleno",
    "UBICACION_INCORRECTA": "Ubicación incorrecta",
    "PUNTO_INEXISTENTE": "El punto ya no existe",
    "OTRO": "Otro problema",
}


def etiqueta_aviso(tipo):
    return TIPOS_CONVENCIONALES.get(tipo, tipo)


def buscar_punto(identificador):
    try:
        if str(UUID(identificador)) != identificador:
            return None
    except (ValueError, TypeError, AttributeError):
        return None
    ruta = Path(current_app.static_folder) / "puntos_reciclaje.json"
    registros = json.loads(ruta.read_text(encoding="utf-8"))
    coincidencias = [p for p in registros if p.get("id_convencional") == identificador]
    if len(coincidencias) != 1:
        return None
    p = coincidencias[0]
    try:
        lat, lon = float(p["latitud"]), float(p["longitud"])
    except (ValueError, TypeError, KeyError):
        return None
    if not (math.isfinite(lat) and math.isfinite(lon) and abs(lat) <= 90 and abs(lon) <= 180):
        return None
    return p


def crear_convencional(p, datos, archivo):
    tipo, comentario = datos.get("tipo"), datos.get("comentario", "")
    if not isinstance(tipo, str) or tipo.strip() not in TIPOS_CONVENCIONALES:
        raise ValueError("Selecciona un problema válido.")
    if not isinstance(comentario, str) or len(comentario.strip()) > MAX_COMENTARIO:
        raise ValueError(f"El comentario admite hasta {MAX_COMENTARIO} caracteres.")
    foto, mime = None, None
    if archivo and archivo.filename:
        foto = archivo.stream.read(MAX_FOTO_BYTES + 1) or None
        if foto and len(foto) > MAX_FOTO_BYTES:
            raise ValueError("La foto no puede superar 5 MB.")
        if foto:
            # Reconocer la firma binaria, no confiar en nombre ni MIME del cliente.
            if foto.startswith(b"\x89PNG\r\n\x1a\n"):
                mime = "image/png"
            elif foto.startswith(b"\xff\xd8\xff"):
                mime = "image/jpeg"
            elif foto[:4] == b"RIFF" and foto[8:12] == b"WEBP":
                mime = "image/webp"
            else:
                raise ValueError("La fotografía no tiene un formato JPG, PNG o WebP válido.")
    lat, lon = float(p["latitud"]), float(p["longitud"])
    direccion = ""
    for segmento in re.split(r"<br\s*/?>", str(p.get("descripcion", "")), flags=re.I):
        limpio = re.sub(r"<[^>]*>", "", segmento).strip()
        for prefijo in ("Dirección ruta ", "Dirección ", "Ubicación ", "Lugar "):
            if limpio.lower().startswith(prefijo.lower()):
                direccion = limpio[len(prefijo):].strip()
                break
        if direccion:
            break
    aviso = AvisoConvencional(punto_convencional_id=p["id_convencional"],
        punto_nombre=str(p.get("nombre") or "Punto de reciclaje"),
        punto_direccion=direccion or f"Latitud {lat}, longitud {lon}",
        latitud=lat, longitud=lon, tipo=tipo.strip(), comentario=comentario.strip(),
        estado="NUEVO", creado_en=datetime.now(timezone.utc).replace(tzinfo=None),
        foto=foto, foto_mime=mime)
    db.session.add(aviso)
    try:
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise
    return aviso


def contar_nuevos():
    return sum(db.session.scalar(db.select(db.func.count()).select_from(modelo).where(modelo.estado == "NUEVO"))
               for modelo in (AvisoCiudadano, AvisoConvencional))


def listar_compartidos(page=1, per_page=50, solo_nuevos=False):
    # Paginación en SQL: no cargar todas las fotografías ni todos los avisos.
    consultas = []
    for origen, modelo in (("inteligente", AvisoCiudadano), ("convencional", AvisoConvencional)):
        q = db.select(literal(origen).label("origen"), modelo.id.label("id"),
                      modelo.estado.label("estado"), modelo.creado_en.label("fecha"))
        consultas.append(q.where(modelo.estado == "NUEVO") if solo_nuevos else q)
    tabla = union_all(*consultas).subquery()
    total = db.session.scalar(db.select(db.func.count()).select_from(tabla))
    filas = db.session.execute(db.select(tabla).order_by(
        case((tabla.c.estado == "NUEVO", 0), else_=1), tabla.c.fecha.desc(),
        tabla.c.origen.asc(), tabla.c.id.desc()).limit(per_page).offset((page-1)*per_page)).all()
    por_origen = {}
    for origen, modelo in (("inteligente", AvisoCiudadano), ("convencional", AvisoConvencional)):
        ids = [f.id for f in filas if f.origen == origen]
        consulta = db.select(modelo).where(modelo.id.in_(ids))
        if modelo is AvisoCiudadano:
            consulta = consulta.options(joinedload(AvisoCiudadano.punto))
        por_origen[origen] = {a.id: a for a in db.session.scalars(consulta)} if ids else {}
    items = [por_origen[f.origen][f.id] for f in filas if f.id in por_origen[f.origen]]
    return SimpleNamespace(items=items, total=total, page=page, has_prev=page > 1,
                           prev_num=page-1, has_next=page*per_page < total, next_num=page+1)
