class API {
  constructor(baseUrl = "") {
    this.baseUrl = baseUrl;
  }

  async request(method, endpoint, { body, headers = {} } = {}) {
    // await wait(5000);
    const url = `${this.baseUrl}${endpoint}`;
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;

    // Set default headers
    const defaultHeaders = {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    };

    // Merge headers
    const mergedHeaders = {
      ...defaultHeaders,
      ...headers,
    };

    // Handle FormData content type
    if (body instanceof FormData) {
      delete mergedHeaders['Content-Type'];
    }

    const config = {
      method,
      headers: mergedHeaders,
    };

    if (body && method !== 'GET') {
      config.body = body instanceof FormData ? body : JSON.stringify(body);
    }

    const response = await fetch(url, config);

    if (!response.ok) {
      let errorData;
      try {
        errorData = await response.json();
      } catch {
        console.log(response)
        errorData = { message: response.statusText };
      }

      const errorMessage = (errorData?.message || '').toLowerCase();
      if (
        token &&
        typeof window !== 'undefined' &&
        (response.status === 401 ||
          errorMessage.includes('invalid token') ||
          errorMessage.includes('token invalid') ||
          errorMessage.includes('jwt malformed') ||
          errorMessage.includes('jwt expired')   ||
          errorMessage.includes("token expired"))
      ) {
        localStorage.removeItem('token');
      }
      // deleted, held or deactivated from MADP: signed out, back to the start page (the sign-in says why)
      if (
        typeof window !== 'undefined' &&
        ['account_deleted', 'account_inactive'].includes(errorData?.code)
      ) {
        localStorage.removeItem('token');
        window.location.assign('/?inactive=1');
        return errorData;
      }

      document.dispatchEvent(
        new CustomEvent('error-received', {
          detail: {
            status: response.status,
            message: errorData.message
          },
        })
      )
      return errorData;//throw new Error(errorData.message || 'Request failed');
    }
    return response.json();

  }
  async getHtml(url, config = { mode: "no-cors" }) {
    console.log(url);

    const response = await fetch(url, config);
    if (!response.ok) {
      let errorData;
      try {
        errorData = await response.json();
        console.log(errorData)
      } catch {

        errorData = { message: response.statusText };
      }

      document.dispatchEvent(
        new CustomEvent('error-received', {
          detail: {
            status: response.status,
            message: errorData.message
          },
        })
      )
      return errorData;//throw new Error(errorData.message || 'Request failed');
    }
    return response
  }
  
  get(endpoint, options = {}) {
    return this.request('GET', endpoint, options);
  }

  post(endpoint, body, options = {}) {
    return this.request('POST', endpoint, { ...options, body });
  }

  put(endpoint, body, options = {}) {
    return this.request('PUT', endpoint, { ...options, body });
  }

  patch(endpoint, body, options = {}) {
    return this.request('PATCH', endpoint, { ...options, body });
  }

  delete(endpoint, body, options = {}) {
    return this.request('DELETE', endpoint, { ...options, body });
  }
  copy(endpoint, body = {}, options = {}) {
    return this.request('COPY', endpoint, { ...options, body });
  }
}

// Export as singleton instance
const api = new API();
export default api;
