# Paso pendiente en Supabase (5 minutos)

La aplicación ya está desplegada y funcionando. Falta **un solo paso**, que
únicamente usted puede hacer porque exige permisos de administrador de la base
de datos (la clave pública de la aplicación no puede crear tablas ni políticas).

## Qué hacer

1. Entre a <https://supabase.com/dashboard/project/nwwtvuptqxphcprzaueb/sql>
2. **New query**
3. Abra el archivo `supabase/setup.sql` de este proyecto, copie **todo** su
   contenido y péguelo en el editor.
4. **Sin seleccionar nada con el mouse**, pulse **Run**.

> ⚠️ El editor de Supabase ejecuta *solo el texto seleccionado*. Si deja algo
> resaltado, se ejecutará a medias. Haga clic en un punto cualquiera del texto
> para quitar la selección antes de pulsar Run.

## Qué debe ver al terminar

Dos tablas de resultados:

- Las **8 tablas** con `rls_activo = true`
- Las **10 cuentas** con `clave_cifrada = true`

## Qué activa ese script

| Cambio | Para qué |
|---|---|
| `registros_delete` | Permite que el **Administrador elimine expedientes** desde la aplicación. Sin esto el botón aparece pero la base rechaza el borrado. |
| `docs_delete_huerfanos` | Permite retirar del almacenamiento los PDF de un expediente eliminado, y limpiar los 41 archivos huérfanos que dejó el fallo de códigos duplicados. |
| `usuarios_delete` por `USR-001` | La cuenta principal queda protegida por su identificador y no por su nombre, para que usted pueda **renombrarla** sin perder la protección. |
| Cifrado de contraseñas (bcrypt) | Hoy **cualquiera puede descargar las contraseñas de todo el personal en texto plano**. Con esto pasan a estar cifradas, la columna deja de poder leerse y la comprobación ocurre dentro del servidor. |

## ¿Se puede perder algo?

No. El script:

- **no borra ningún registro, expediente ni documento**;
- es idempotente (se puede ejecutar varias veces);
- convierte las contraseñas actuales a su forma cifrada **conservando las
  mismas claves**: nadie tiene que cambiar su contraseña ni queda fuera.

Mientras no lo ejecute, la aplicación detecta que la protección no está puesta
y sigue funcionando con el método anterior. No hay que coordinar nada: en
cuanto el script corra, la aplicación cambia sola al modo seguro.

## Después de ejecutarlo

Compruebe que todo sigue en orden:

1. Cierre sesión y vuelva a entrar con su usuario y contraseña de siempre.
2. Abra un expediente y ábrale un PDF.
3. En **Usuarios Sistema → Editar**, cambie el nombre de la cuenta principal
   por el que corresponda.
