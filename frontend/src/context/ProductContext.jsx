import React, { createContext, useState, useEffect, useCallback, useRef } from 'react';

export const ProductContext = createContext();

const BACKEND_URL = 'https://panaderia-2syo.onrender.com';

const BASE_URL =
  import.meta.env.VITE_API_URL ||
  (window.location.hostname === 'localhost' ? 'http://localhost:5000' : BACKEND_URL);

const API_URL = `${BASE_URL.replace(/\/+$/, '')}/api/products`;
const PRODUCTS_CACHE_KEY = 'mg_cached_products';

export const ProductProvider = ({ children }) => {
  const [products, setProducts] = useState(() => {
    try {
      const cached = localStorage.getItem(PRODUCTS_CACHE_KEY);
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });

  const inFlightRef = useRef(null);
  const lastFetchedAtRef = useRef(0);

  const fetchProducts = useCallback(async ({ force = false } = {}) => {
    if (!navigator.onLine) return;

    const now = Date.now();
    if (!force && now - lastFetchedAtRef.current < 1500) {
      return inFlightRef.current;
    }

    if (inFlightRef.current) {
      return inFlightRef.current;
    }

    const requestPromise = (async () => {
      try {
        const response = await fetch(API_URL, { cache: 'no-store' });
        const contentType = response.headers.get('content-type');

        if (!response.ok || !contentType || !contentType.includes('application/json')) {
          const text = await response.text();
          console.error('⚠️ Respuesta no JSON en GET /api/products:', response.status, text);
          return;
        }

        const data = await response.json();
        const validList = Array.isArray(data) ? data : [];
        lastFetchedAtRef.current = Date.now();
        setProducts(validList);
        try {
          localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(validList));
        } catch (err) {
          console.warn('No se pudo cachear productos localmente:', err);
        }
      } catch (error) {
        console.warn('Sin conexión para actualizar productos, usando copia local:', error);
      } finally {
        inFlightRef.current = null;
      }
    })();

    inFlightRef.current = requestPromise;
    return requestPromise;
  }, []);

  useEffect(() => {
    fetchProducts({ force: true });

    const handleOnline = () => {
      fetchProducts({ force: true });
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [fetchProducts]);

  const addProduct = async (productData) => {
    try {
      const formattedPayload = {
        name: productData.name,
        category: productData.category || 'Panadería',
        cogs: parseFloat(productData.cogs || productData.cost || 0),
        allowByUnit: productData.allowByUnit ?? (productData.sellType === 'unidad' || true),
        allowByWeight: productData.allowByWeight ?? (productData.sellType === 'peso'),
        allowByPorcion: productData.allowByPorcion ?? (productData.sellType === 'porcion'),
        priceUnit: parseFloat(productData.priceUnit || (productData.sellType === 'unidad' ? productData.price : 0) || 0),
        priceKg: parseFloat(productData.priceKg || (productData.sellType === 'peso' ? productData.price : 0) || 0),
        pricePorcion: parseFloat(productData.pricePorcion || (productData.sellType === 'porcion' ? productData.price : 0) || 0),
        price: parseFloat(productData.price || 0),
        stockUnits: parseFloat(productData.stockUnits || (productData.sellType === 'unidad' ? productData.stock : 0) || 0),
        stockGrams: parseFloat(productData.stockGrams || (productData.sellType === 'peso' ? productData.stock : 0) || 0),
        stockPorciones: parseFloat(productData.stockPorciones || (productData.sellType === 'porcion' ? productData.stock : 0) || 0),
        stock: parseFloat(productData.stock || 0)
      };

      const response = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formattedPayload)
      });

      const contentType = response.headers.get('content-type');

      if (!response.ok || !contentType || !contentType.includes('application/json')) {
        const text = await response.text();
        console.error('⚠️ Error en POST /api/products:', response.status, text);
        alert(`Error al guardar (${response.status}): Revisá los datos enviados o que la API esté activa.`);
        return null;
      }

      const savedProduct = await response.json();
      setProducts((prev) => {
        const updated = [savedProduct, ...prev];
        try {
          localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(updated));
        } catch {}
        return updated;
      });
      return savedProduct;
    } catch (error) {
      console.error('Error de red en addProduct:', error);
      return null;
    }
  };

  const updateProduct = async (id, updatedData) => {
    try {
      const response = await fetch(`${API_URL}/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedData)
      });

      const contentType = response.headers.get('content-type');

      if (!response.ok || !contentType || !contentType.includes('application/json')) {
        const text = await response.text();
        console.error('⚠️ Error en PUT /api/products:', response.status, text);
        return;
      }

      const updatedProduct = await response.json();
      setProducts((prev) => {
        const updated = prev.map((p) => ((p._id || p.id) === id ? updatedProduct : p));
        try {
          localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(updated));
        } catch {}
        return updated;
      });
    } catch (error) {
      console.error('Error en updateProduct:', error);
    }
  };

  const deleteProduct = async (id) => {
    try {
      const response = await fetch(`${API_URL}/${id}`, { method: 'DELETE' });
      if (!response.ok) return;
      setProducts((prev) => {
        const updated = prev.filter((p) => (p._id || p.id) !== id);
        try {
          localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(updated));
        } catch {}
        return updated;
      });
    } catch (error) {
      console.error('Error en deleteProduct:', error);
    }
  };

  return (
    <ProductContext.Provider
      value={{
        products,
        addProduct,
        updateProduct,
        deleteProduct,
        fetchProducts
      }}
    >
      {children}
    </ProductContext.Provider>
  );
};
