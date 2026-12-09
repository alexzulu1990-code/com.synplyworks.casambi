
CASAMBI CONTROLLER FOR HOMEY
CONTROLADOR CASAMBI PARA HOMEY

==================================================
ESPAÑOL
==================================================

1. DESCRIPCIÓN

Integración de redes de iluminación Casambi en Homey
mediante la API y el gateway de Casambi.

Esta versión experimental amplía y mejora la
aplicación original desarrollada por Leon van der Ree.

El objetivo es mejorar la compatibilidad con
diferentes dispositivos, fabricantes y perfiles
de iluminación Casambi.


2. FUNCIONALIDADES

- Interfaz disponible en español, inglés y neerlandés.
- Descubrimiento mediante inventario y estado de red.
- Compatibilidad experimental con Luminaire y Driver.
- Normalización de identificadores de dispositivos.
- Encendido y apagado.
- Regulación de intensidad.
- Regulación de temperatura de color.
- Procesamiento de controles anidados.
- Detección de controles avanzados Slider.
- Gestión centralizada de conexiones.
- Reutilización de sesiones y conexiones WebSocket.
- Reconexión con espera progresiva.
- Liberación de recursos y temporizadores.
- Gestión de errores traducidos.
- Diagnóstico de dispositivos y perfiles.
- Pruebas automatizadas mediante GitHub Actions.


3. REQUISITOS

- Homey compatible con SDK 3.
- Red Casambi operativa.
- Gateway Casambi compatible con acceso remoto.
- Cuenta Casambi autorizada.
- Clave API válida proporcionada por Casambi.
- Node.js 22 para el entorno de desarrollo y pruebas.
- Homey CLI para la instalación experimental.


4. CONFIGURACIÓN DE LA API

Crear un archivo env.json en la raíz del proyecto
local con la siguiente estructura:

{
  "API_KEY": "YOUR_CASAMBI_API_KEY"
}

Sustituir YOUR_CASAMBI_API_KEY por la clave personal
proporcionada por Casambi.

No compartir ni publicar la clave API.

El archivo env.json está excluido del repositorio
mediante .gitignore.

No incorporar credenciales reales al código fuente,
documentación, pruebas o registros de diagnóstico.

El uso de la API debe respetar las condiciones
establecidas por Casambi.


5. INSTALACIÓN EXPERIMENTAL

Clonar el repositorio:

git clone https://github.com/alexzulu1990-code/com.synplyworks.casambi.git

Acceder al directorio:

cd com.synplyworks.casambi

Instalar dependencias:

npm ci

Compilar TypeScript:

npm run build

Ejecutar pruebas automatizadas:

npm test

Instalar Homey CLI:

npm install -g homey

Iniciar sesión en Homey:

homey login

Validar la aplicación:

homey app validate

Ejecutar la aplicación en modo desarrollo:

homey app run

Instalar la aplicación:

homey app install

Antes de instalar, comprobar el Homey seleccionado
y configurar el archivo local env.json.

Esta versión conserva el identificador de la
aplicación original:

com.synplyworks.casambi

La instalación puede sustituir una versión existente.
Revisar los dispositivos, configuraciones y Flows
antes de realizar cualquier cambio.


6. PRUEBAS AUTOMATIZADAS

Las pruebas cubren tres áreas principales:

- Descubrimiento de dispositivos.
- Controles de iluminación.
- Comunicación y gestión de conexiones.

GitHub Actions ejecuta automáticamente:

- Instalación de dependencias.
- Compilación TypeScript.
- Pruebas automatizadas.
- Validación mediante Homey CLI.

Las pruebas utilizan dispositivos, credenciales
y conexiones simuladas.

No requieren una clave API real.


7. SEGURIDAD

- Exclusión de la clave API del repositorio.
- Diagnósticos sin exposición intencionada de secretos.
- Gestión centralizada de clientes.
- Reutilización de sesiones.
- Liberación de conexiones y temporizadores.
- Validación de identificadores de dispositivos.
- Tratamiento de errores de comunicación.

La exclusión mediante .gitignore no elimina secretos
que hayan sido publicados anteriormente.


8. LIMITACIONES ACTUALES

Esta aplicación se encuentra en desarrollo.

La compatibilidad con dispositivos físicos todavía
debe verificarse mediante la API real de Casambi.

La compatibilidad con luminarias Occhio, incluyendo
Mito volo, y reguladores Casambi CBU-TED constituye
uno de los objetivos del proyecto.

La detección de controles avanzados no implica
que todos sus canales puedan controlarse.

La renovación automática de sesiones caducadas
está pendiente de implementación.

La gestión específica de los límites HTTP 429
también está pendiente de desarrollo.

La superación de las pruebas automatizadas no
garantiza la compatibilidad con todas las luminarias.


9. REPOSITORIO Y SOPORTE

Repositorio de desarrollo:

https://github.com/alexzulu1990-code/com.synplyworks.casambi

Comunicación de errores:

https://github.com/alexzulu1990-code/com.synplyworks.casambi/issues

Proyecto experimental independiente.

No constituye una integración oficial de Casambi,
Occhio o Athom.


==================================================
ENGLISH
==================================================

1. DESCRIPTION

Integration of Casambi lighting networks into Homey
through the Casambi API and gateway.

This experimental version extends and improves
the original application developed by Leon van der Ree.

The project aims to improve compatibility with
different Casambi devices, manufacturers and
lighting profiles.


2. FEATURES

- Spanish, English and Dutch localization.
- Inventory and network state device discovery.
- Experimental Luminaire and Driver support.
- Device identifier normalization.
- On/off lighting control.
- Brightness control.
- Color temperature control.
- Nested lighting control processing.
- Advanced Slider control detection.
- Centralized connection management.
- Session and WebSocket connection reuse.
- Progressive reconnection backoff.
- Connection and timer cleanup.
- Localized error handling.
- Device and fixture diagnostics.
- Automated testing through GitHub Actions.


3. REQUIREMENTS

- Homey compatible with SDK 3.
- Operational Casambi network.
- Compatible Casambi gateway with remote access.
- Authorized Casambi account.
- Valid API key provided by Casambi.
- Node.js 22 for development and testing.
- Homey CLI for experimental installation.


4. API CONFIGURATION

Create a local env.json file in the project root:

{
  "API_KEY": "YOUR_CASAMBI_API_KEY"
}

Replace YOUR_CASAMBI_API_KEY with the personal
API key provided by Casambi.

Never share or publish your API key.

The env.json file is excluded from the repository
through .gitignore.

Do not include real credentials in source code,
documentation, tests or diagnostic logs.

API usage must comply with Casambi's terms.


5. EXPERIMENTAL INSTALLATION

Clone the repository:

git clone https://github.com/alexzulu1990-code/com.synplyworks.casambi.git

Enter the project directory:

cd com.synplyworks.casambi

Install dependencies:

npm ci

Compile TypeScript:

npm run build

Run automated tests:

npm test

Install Homey CLI:

npm install -g homey

Log in to Homey:

homey login

Validate the application:

homey app validate

Run the application in development mode:

homey app run

Install the application:

homey app install

Before installation, verify the selected Homey
and configure the local env.json file.

This version retains the original application ID:

com.synplyworks.casambi

Installation may replace an existing version.
Review existing devices, settings and Flows
before making any changes.


6. AUTOMATED TESTING

Automated tests cover three main areas:

- Device discovery.
- Lighting controls.
- Communication and connection management.

GitHub Actions automatically performs:

- Dependency installation.
- TypeScript compilation.
- Automated testing.
- Homey CLI application validation.

Tests use simulated devices, credentials
and connections.

A real Casambi API key is not required.


7. SECURITY

- API key exclusion from the repository.
- Diagnostics designed to avoid exposing secrets.
- Centralized client management.
- Session reuse.
- Connection and timer cleanup.
- Device identifier validation.
- Communication error handling.

The .gitignore file does not remove previously
published secrets.


8. CURRENT LIMITATIONS

This application is under development.

Physical device compatibility must still be
verified using the real Casambi API.

Improved compatibility with Occhio luminaires,
including Mito volo, and Casambi CBU-TED dimmers
is a project objective.

Advanced control detection does not imply
independent control of every lighting channel.

Automatic renewal of expired sessions remains
pending implementation.

Dedicated HTTP 429 rate-limit handling also
remains pending development.

Passing automated tests does not guarantee
compatibility with every Casambi luminaire.


9. REPOSITORY AND SUPPORT

Development repository:

https://github.com/alexzulu1990-code/com.synplyworks.casambi

Issue reporting:

https://github.com/alexzulu1990-code/com.synplyworks.casambi/issues

Independent experimental project.

This is not an official integration from Casambi,
Occhio or Athom.


==================================================
CREDITS / CRÉDITOS
==================================================

Original developer:
Leon van der Ree

Original repository:
https://github.com/lvanderree/com.synplyworks.casambi

Experimental development repository:
https://github.com/alexzulu1990-code/com.synplyworks.casambi

Original authorship and applicable license terms
must be respected.

Se respetarán la autoría original y las condiciones
de licencia aplicables.
==================================================
