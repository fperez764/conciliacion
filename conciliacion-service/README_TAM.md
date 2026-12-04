# Guía de Expansión de Disco en VM Proxmox (AlmaLinux)

## Problema Original
El disco raíz `/` estaba al 100% de capacidad (17G), causando errores en la instalación del servidor VS Code Remote-SSH.

## Solución Implementada

### 1. Verificación de Espacio en Disco
```bash
df -h
```
Resultado previo: `/dev/mapper/almalinux-root` al 100% (17G usado, 20K disponible).

### 2. Aumento de Disco desde Proxmox
1. Seleccionar VM en Proxmox → **Hardware** → **Hard Disk**
2. Clic en **Resize**
3. Aumentar tamaño (ej: de 17G a 50G)
4. Clic en **Resize disk**

### 3. Expansión de Partición desde Consola de la VM

#### Paso 1: Redimensionar partición con fdisk
```bash
fdisk /dev/sda
```

Dentro de fdisk, ejecutar en orden:
```
d    # Eliminar partición 2
2    # Número de partición a eliminar

n    # Nueva partición
p    # Primaria
2    # Número de partición
Enter    # Sector de inicio por defecto (mismo)
Enter    # Sector final por defecto (todo el espacio disponible)

p    # Verificar cambios

w    # Escribir cambios y salir
```

Confirmar:
- **N** cuando pregunte si desea eliminar la firma LVM2_member
- El inicio de la partición debe permanecer igual
- El tamaño debe ser mayor (~29G)

#### Paso 2: Reiniciar la VM
```bash
reboot
```

#### Paso 3: Expandir LVM y Sistema de Archivos
```bash
# Redimensionar volumen físico
pvresize /dev/sda2

# Expandir volumen lógico
lvextend -l +100%FREE /dev/mapper/almalinux-root

# Redimensionar sistema de archivos XFS
xfs_growfs /

# Verificar espacio disponible
df -h /
```

## Problemas Encontrados y Soluciones

### Error: `growpart: command not found`
**Solución:** Se utilizó `fdisk` manualmente en lugar de `growpart`.

### Problema: No se puede acceder por SSH después del reinicio
**Causa:** La interfaz de red `ens18` no tenía IP asignada después del reinicio.

**Solución:**
```bash
# Verificar estado de red
systemctl status NetworkManager

# Activar conexión de red
nmcli connection show
nmcli connection up ens18

# Reiniciar NetworkManager si es necesario
systemctl restart NetworkManager
nmcli connection up ens18

# Verificar IP asignada
ip addr show ens18
```

### Problema: Interfaz `ens18` sin IP
**Verificación:**
```bash
ip addr show
```
La interfaz `ens18` aparecía sin dirección IP asignada, aunque estaba en estado UP.

## Comandos Útiles de Diagnóstico

```bash
# Verificar espacio en disco
df -h

# Verificar particiones
lsblk

# Verificar volumen lógico
lvs

# Verificar volumen físico
pvs

# Verificar estado de red
ip addr show

# Verificar servicios de red
systemctl status NetworkManager
systemctl status sshd
```

## Resultado Final
Después de la expansión, el espacio disponible en `/` aumentó de 17G a ~28-29G, resolviendo el problema de espacio insuficiente.

## Notas Importantes
- Siempre hacer backup antes de manipular particiones
- Verificar el tipo de sistema de archivos (XFS vs ext4) antes de expandir
- En AlmaLinux/RHEL, el sistema de archivos por defecto es XFS (usar `xfs_growfs`)
- En Debian/Ubuntu, el sistema de archivos por defecto es ext4 (usar `resize2fs`)
- El nombre de la interfaz de red puede cambiar después de redimensionar el disco (ej: de `eth0` a `ens18`)