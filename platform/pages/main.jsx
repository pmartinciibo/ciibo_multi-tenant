import React from 'react';
import { createRoot } from 'react-dom/client';
import { boot } from './api.js';
import { Login } from './Login.jsx';
import { Admin } from './Admin.jsx';
import { TenantUsers } from './TenantUsers.jsx';

const pages = { login: Login, admin: Admin, users: TenantUsers };
const element = document.getElementById('root');
const Page = pages[element?.dataset.page || boot.page];
if (element && Page) createRoot(element).render(<Page />);
