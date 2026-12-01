# Validación de entrega — Hito 9

Fecha: 8 de octubre de 2026. Revisión del código actual y ejecución local en Windows PowerShell. Alcance: documentación, revisión de seguridad y validación; sin cambios de lógica, modelos, rutas, transporte, vistas, estilos o Arduino. Sin commits ni instalación de dependencias.

## Resultados ejecutados

| Comprobación | Resultado |
| --- | --- |
| `.\.venv\Scripts\python.exe -m unittest discover -s tests -v` | **81 pruebas aprobadas**, 46,213 s |
| `python -m compileall -q app tests config.py run.py seed.py udp_worker.py migrate_hito8.py` (usando `.venv`) | Sin errores de sintaxis |
| `node --check` de `main.js`, `mapa_publico.js`, `panel.js` y `tests/visual_browser.js` | Sin errores de sintaxis |
| `node tests/test_mapa_refresh.js` | Filtro, actualización de tarjetas/popups, reutilización de marcadores y reintento aprobados |
| `node tests/test_panel_refresh.js` | Polling, actualización, texto seguro, reintento y sesión vencida aprobados |
| `python -m pip check` (usando `.venv`) | Sin incompatibilidades declaradas |
| `git diff --check` | Sin errores de whitespace |
| `git check-ignore` sobre rutas de prueba | Todos los patrones sensibles solicitados ignorados |
| `git ls-files` para esos patrones sensibles | Ningún archivo versionado encontrado |
| `git status --short` | Cambios del hito limitados a `.env.example`, `README.md` y este documento |

Los mensajes de rechazo de dispositivo, replay, validación o base de datos emitidos en unittest son esperados en pruebas negativas; la suite terminó con `OK`. Incluye un socket UDP IPv4 real en loopback, datagrama cifrado con claves ficticias, aceptación, persistencia y cierre limpio. No se usaron secretos ni se verificó una transmisión física del Arduino durante este hito.

## Inicialización y reapertura

Se creó una base SQLite nueva en un directorio temporal dentro de `instance/`, con configuración de pruebas y una clave de sesión ficticia. Se ejecutaron `db.create_all()` y `cargar_datos()`; se repitió el seed y se compararon conteos:

| Entidad | Primera carga | Segunda carga |
| --- | --- | --- |
| Usuario | 2 | 2 |
| PuntoReciclaje | 3 | 3 |
| Contenedor | 3 | 3 |
| DispositivoIoT | 1 | 1 |

Se confirmó `PRAGMA foreign_keys=1`. Después se cerraron las conexiones, se creó otra instancia de la aplicación apuntando a esa base y se verificaron consultas y login con las credenciales demo a través del formulario y su token CSRF. La base temporal se retiró al finalizar; no se cambió `instance/ecovaldivia.db`.

Esto comprueba creación de esquema, idempotencia del seed, persistencia entre instancias y acceso funcional con las dependencias ya instaladas. **No se ejecutó una instalación desde cero en otro equipo o un entorno nuevo**, ni se descargaron paquetes. Los comandos para hacerlo están en el [README](../README.md).

## Rutas y autorización comprobadas

Comprobación con cliente de pruebas Flask sobre la base nueva. Los logins se realizaron por POST `/login` con CSRF válido; no se desactivó seguridad.

| Ruta | Anónimo | Operador | Administrador |
| --- | --- | --- | --- |
| `/` | 200 | — | — |
| `/login` | 200 | — | — |
| `/public/datos` | 200 | — | — |
| `/panel` | 302 a login | 200 | 200 |
| `/admin` | 302 a login | 403 | 200 |
| `/operacion/alertas` | 302 a login | 200 | 200 |
| `/operacion/historial` | 302 a login | 200 | 200 |
| `/panel/datos` | Cubierto por unittest | 200 | 200 |

La suite también cubre CSRF, desactivación de usuarios, permisos de administración, simulación, vaciados, confirmación de llenado, persistencia selectiva, anti-replay y exclusión de datos privados en el endpoint público. No sustituye una revisión de navegador con telemetría física. Los pasos manuales de mapa, actualización y red local están en el README.

## Revisión de seguridad

### Controles encontrados

- Hash de contraseñas con Werkzeug; verificación equivalente para usuarios desconocidos y mensaje de fallo genérico.
- Flask-Login, autorización de roles y rechazo de cuentas inactivas. Administración restringida a administrador; operación a operador/administrador.
- CSRF con token de sesión y comparación segura en operaciones POST, incluido login y logout.
- Cookies HttpOnly y SameSite=Lax. Clave de sesión externa opcional y generación temporal si falta.
- Validación de datos administrativos y de sensores numéricos, finitos y positivos; restricciones SQL, claves foráneas SQLite activadas y rollback en errores de persistencia.
- HMAC-SHA256 con comparación segura, autenticación AEAD, AAD fijo, comprobación NONCE contra BOOT/SEQ y claves obligatorias de 32 bytes suministradas por entorno.
- Identidad del dispositivo por configuración; no por IP ni ID de medición. Anti-replay utiliza estado persistente incluso en lecturas que no crean fila histórica.
- JSON público limitado a puntos/materiales/contenedores activos, coordenadas y estado. No contiene IP, BOOT, SEQ, usuarios ni claves. Jinja serializa JSON y el JavaScript usa nodos/textContent para contenido recibido.
- Logs UDP no imprimen claves ni ciphertext completo; el worker se ejecuta explícitamente y no envía comandos.

### Exclusiones y alcance de la inspección

`.gitignore` contiene `.env`, `.venv/`, `__pycache__/`, `*.pyc`, `instance/`, `*.db`, `secrets*`, `serviceAccountKey.json` y `legacy_reference/`. Se verificaron sus efectos con nombres de prueba y la ausencia de rutas versionadas coincidentes. Se conserva `.env.example` como documentación con marcadores que no pasan la validación de claves.

No se abrieron `.env`, archivos de secretos, cuentas de servicio ni el servidor antiguo para buscar valores. Esta revisión no es una auditoría del historial Git ni garantiza que archivos con otros nombres no contengan información sensible. Nombres como `.env.local` no están cubiertos por el patrón `.env` actual: antes de usarlos, comprobar su exclusión. No se borraron archivos ni se modificaron secretos.

### Riesgos y límites pendientes

| Hallazgo | Implicación para entrega |
| --- | --- |
| Credenciales demo públicas | Cambiarlas/desactivar cuentas antes de un uso real; el seed no cambia usuarios existentes |
| Servidor Flask de desarrollo en `0.0.0.0:5000`, HTTP y cookie sin Secure | Usar solo para demostración en red confiable; publicación real requiere despliegue y HTTPS adecuados |
| SECRET_KEY temporal si falta variable | Las sesiones se invalidan al reiniciar; configurar una clave estable secreta para uso persistente |
| Sin limitación específica de intentos de login o tasa UDP | Exposición a intentos repetidos y consumo de recursos si se publica en una red no confiable |
| BOOT nuevo se acepta como reinicio, sin lista de retirados | Un replay de BOOT anterior no se rechaza siempre; la unicidad histórica solo protege lecturas persistidas |
| Un identificador y un par de claves configurados por worker | No hay aprovisionamiento ni aislamiento de múltiples dispositivos en el mismo worker; una clave compartida comprometida permite suplantar su telemetría |
| Simulación y lectura real pueden apuntar al mismo dispositivo | La simulación modifica BOOT/SEQ y confirmación; no mezclarlas durante operación real |
| SQLite y un worker por dispositivo | No hay garantía de concurrencia entre múltiples listeners; no iniciar duplicados |
| Dependencias Python sin versiones fijadas | Una instalación futura puede diferir de este entorno validado |
| Bootstrap/Leaflet por CDN y teselas OpenStreetMap | Dependencia de Internet para mapa y presentación completa; mantener atribución visible |

Se documentan estos hallazgos sin alterar comportamiento ni introducir medidas nuevas en este hito.

### Cuentas de demostración en producción

Las versiones anteriores podían crear cuentas activas con contraseñas públicas al iniciar. Esas credenciales deben considerarse expuestas. El arranque actual y el seed de datos agregan solo registros operacionales. El Blueprint declara `ECOV_ENTORNO=produccion`. Las cuentas demo requieren el comando explícito, una base SQLite local y un entorno de desarrollo fuera de Render. Las cuentas existentes se conservan tal como están, incluidas las creadas por versiones anteriores. [render.yaml](../render.yaml) · [run.py](../run.py) · [seed.py](../seed.py)

#### Revisión autorizada antes del despliegue

1. Confirmar la rama vinculada a Render y su política de despliegue automático. Coordinar una ventana de revisión y disponer de un respaldo protegido de la base antes de intervenir. Identificar las cuentas por ID, rol, estado y titularidad. Un nombre como `admin` u `operador` también puede pertenecer a una cuenta legítima.
2. Comprobar si las cuentas candidatas siguen usando una contraseña publicada mediante `Usuario.verificar_password` en un entorno autorizado. Registrar solo ID, resultado y decisión. Conservar fuera de los registros las contraseñas y los hashes.
3. Verificar que un administrador legítimo puede iniciar sesión y abrir Administración → Usuarios. Si falta uno, aprovisionarlo con el procedimiento de abajo. A continuación, desactivar las cuentas confirmadas como demo después de obtener autorización para los IDs concretos. Conservar las filas y el historial asociado. Verificar que los accesos de usuarios legítimos siguen funcionando.
4. Para una cuenta legítima que reutilizó una contraseña publicada, coordinar su cambio y la revocación de sesiones antes de reanudar el acceso. El login actual carga sesiones por ID. Desactivar la cuenta impide su uso mientras esté inactiva. Cambiar la contraseña, o desactivar y volver a activar la cuenta, no revoca por sí solo las cookies previas. Cualquier cambio del mecanismo de sesiones requiere una intervención autorizada por separado. Verificar que la versión elegida para un eventual rollback tampoco cree cuentas demo. [Carga de sesiones](../app/routes/auth.py)

#### Aprovisionamiento de un administrador legítimo

Si hay un administrador con acceso, usar Administración → Usuarios para crear una cuenta nominal. Si falta, un operador autorizado puede usar un equipo de confianza, la versión revisada de la aplicación y una conexión externa a PostgreSQL con TLS y acceso restringido a su IP. El esquema debe existir. Obtener `DATABASE_URL` de un canal de secretos y cargarla solo en el entorno del proceso. Conservar la conexión fuera de argumentos, archivos versionados e historial de consola. [Conexión a Render Postgres](https://render.com/docs/postgresql-creating-connecting)

Desde la raíz del proyecto, abrir un shell de la factoría de Flask. Este comando abre un contexto administrativo sin ejecutar el arranque de `run.py`.

```powershell
$env:FLASK_SKIP_DOTENV = "1"
.\.venv\Scripts\python.exe -m flask --app app:create_app shell
```

En ese shell, comparar el destino con el registro de la intervención y proporcionar un identificador nuevo y una contraseña única. El bloque usa la validación de cuentas existente, rechaza un identificador ocupado y registra solo el ID de la cuenta creada.

```python
from getpass import GetPassWarning, getpass
from warnings import catch_warnings, simplefilter
from sqlalchemy.exc import SQLAlchemyError
from app.extensions import db
from app.models import Usuario
from app.services.usuario_service import validar_usuario

def aprovisionar_administrador():
    url = db.engine.url
    if url.get_backend_name() != "postgresql" or not url.host or not url.database:
        raise RuntimeError("Se requiere el destino PostgreSQL autorizado.")
    if url.query.get("sslmode") not in {"require", "verify-ca", "verify-full"}:
        raise RuntimeError("La conexión debe exigir TLS.")
    destino = f"{url.host}/{url.database}"
    print(f"Destino: {destino}")
    if input("Confirma host/base según el registro autorizado: ").strip() != destino:
        raise RuntimeError("Destino no confirmado.")
    nombre = input("Nombre del titular: ")
    username = input("Usuario nuevo: ")
    with catch_warnings():
        simplefilter("error", GetPassWarning)
        password = getpass("Contraseña: ")
        confirmacion = getpass("Confirma la contraseña: ")
    try:
        valores, password = validar_usuario({
            "nombre": nombre, "username": username, "rol": "administrador",
            "activo": "1", "password": password, "password_confirmacion": confirmacion,
        }, None, None)
        usuario = Usuario(**valores)
        usuario.establecer_password(password)
        db.session.add(usuario)
        db.session.flush()
        usuario_id = usuario.id
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        raise RuntimeError("Alta revertida. Revisa el destino o el estado de la base.") from None
    print(f"Administrador creado. ID: {usuario_id}")

aprovisionar_administrador()
```

Cerrar el shell, retirar el acceso temporal y verificar el inicio de sesión del nuevo administrador en una sesión independiente. Si el procedimiento forma parte de una intervención en producción, registrar el resultado y conservar la configuración de `SECRET_KEY`.

## Entorno comprobado y reproducibilidad

Versiones observadas localmente, como referencia de validación, no como un archivo de bloqueo:

| Componente | Versión |
| --- | --- |
| Python | 3.14.4 |
| Node.js | 24.15.0 |
| Flask | 3.1.3 |
| Flask-SQLAlchemy | 3.1.1 |
| SQLAlchemy | 2.1.3 |
| Flask-Login | 0.6.3 |
| cryptography | 50.0.2 |
| Werkzeug | 3.1.9 |
| Jinja2 | 3.1.6 |

La instalación documentada usa un entorno virtual y `requirements.txt`; la base nueva puede generarse con `seed.py`. Una base antigua debe respaldarse y migrarse según su versión: `migrate_hito8.py` solo cubre las columnas de confirmación indicadas, no cualquier esquema histórico. `.env` no se carga automáticamente: configurar variables en la terminal del proceso.

La reproducción en otro equipo debe registrar sus versiones resueltas, ejecutar la suite y probar el acceso desde su navegador/red. La red local, el firewall y las claves compartidas con el Arduino son configuraciones externas no verificadas por una base temporal o unittest.
