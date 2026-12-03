import React, { createContext, useState, useEffect } from 'react';

export const AuthContext = createContext();

const OFFLINE_VAULT_KEY = 'mg_offline_users_vault';

// Genera un hash SHA-256 para no guardar contraseñas en texto plano en el navegador
const hashPassword = async (password) => {
  try {
    const encoder = new TextEncoder();
    const data = encoder.encode(`mg_panaderia_salt_${password}`);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    // Fallback simple si el contexto no soporta crypto.subtle
    return btoa(`mg_salt_${password}`);
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const storedUser = localStorage.getItem('mg_user');
    if (storedUser) {
      try {
        setUser(JSON.parse(storedUser));
      } catch {
        localStorage.removeItem('mg_user');
      }
    }
    setLoading(false);
  }, []);

  // Guarda o actualiza el usuario en la bóveda local tras un login exitoso online
  const saveUserToOfflineVault = async (identifier, password, userData) => {
    try {
      const vault = JSON.parse(localStorage.getItem(OFFLINE_VAULT_KEY) || '[]');
      const passHash = await hashPassword(password);
      const cleanId = identifier.trim().toLowerCase();

      const entry = {
        identifier: cleanId,
        email: (userData.email || cleanId).toLowerCase(),
        username: (userData.username || '').toLowerCase(),
        passHash,
        userData: {
          ...userData,
          isOfflineSession: false
        }
      };

      const filtered = vault.filter(
        (u) => u.identifier !== cleanId && u.email !== entry.email
      );
      localStorage.setItem(OFFLINE_VAULT_KEY, JSON.stringify([...filtered, entry]));
    } catch (e) {
      console.warn('No se pudo actualizar la bóveda offline de usuarios:', e);
    }
  };

  // Valida credenciales contra la bóveda local cuando no hay internet
  const loginOffline = async (identifier, password) => {
    const cleanId = identifier.trim().toLowerCase();
    const passHash = await hashPassword(password);

    // 1. Buscar en la bóveda de usuarios que ya iniciaron sesión previamente en este equipo
    try {
      const vault = JSON.parse(localStorage.getItem(OFFLINE_VAULT_KEY) || '[]');
      const matched = vault.find(
        (u) =>
          (u.identifier === cleanId || u.email === cleanId || u.username === cleanId) &&
          u.passHash === passHash
      );

      if (matched) {
        const offlineUser = { ...matched.userData, isOfflineSession: true };
        setUser(offlineUser);
        localStorage.setItem('mg_user', JSON.stringify(offlineUser));
        return { success: true, user: offlineUser, offline: true };
      }
    } catch (e) {
      console.error('Error leyendo bóveda offline:', e);
    }

    // 2. Fallback de emergencia de fábrica
    if (cleanId === 'mgpanaderiayconfiteria@gmail.com' && password === 'pana80y2') {
      const adminUser = {
        _id: 'USR-ADMIN',
        email: cleanId,
        name: 'MG Administrador',
        role: 'admin',
        isAdmin: true,
        isOfflineSession: true
      };
      setUser(adminUser);
      localStorage.setItem('mg_user', JSON.stringify(adminUser));
      return { success: true, user: adminUser, offline: true };
    }

    if (cleanId === 'caja@mgpanaderia.com' && password === 'caja123') {
      const cajeroUser = {
        _id: 'USR-CAJA1',
        email: cleanId,
        name: 'Empleado Caja',
        role: 'cajero',
        isAdmin: false,
        isOfflineSession: true
      };
      setUser(cajeroUser);
      localStorage.setItem('mg_user', JSON.stringify(cajeroUser));
      return { success: true, user: cajeroUser, offline: true };
    }

    return {
      success: false,
      message:
        'Sin conexión a internet. Este usuario no tiene sesión guardada en este equipo o la contraseña es incorrecta.'
    };
  };

  const login = async (email, password) => {
    // Si no hay señal, validar directo contra la bóveda local sin esperar timeout de red
    if (!navigator.onLine) {
      return await loginOffline(email, password);
    }

    try {
      const response = await fetch(
        `${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/api/auth/login`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        return { success: false, message: data.message || 'Credenciales incorrectas' };
      }

      setUser(data);
      localStorage.setItem('mg_user', JSON.stringify(data));
      if (data.token) {
        localStorage.setItem('mg_token', data.token);
      }

      // Guardar credenciales hasheadas en la bóveda local para futuros cortes de internet
      await saveUserToOfflineVault(email, password, data);

      return { success: true, user: data };
    } catch (error) {
      // Si falló la red o el servidor estaba dormido/caído, intentar ingreso local
      console.warn('Servidor inaccesible, intentando ingreso local...', error);
      return await loginOffline(email, password);
    }
  };

  // Cierre de sesión centralizado (conserva bóveda offline y sesiones de caja)
  const logout = () => {
    setUser(null);
    localStorage.removeItem('mg_user');
    localStorage.removeItem('mg_token');
  };

  const value = {
    user,
    currentUser: user,
    loading,
    login,
    logout,
    isAdmin: user?.role === 'admin' || user?.isAdmin === true,
    isCajero: user?.role === 'cajero' || user?.role === 'empleado'
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
};