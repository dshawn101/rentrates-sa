// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
import {MemoryRouter,useLocation} from 'react-router-dom';
import {AppRoutes} from '../src/AppRoutes';

const mocks=vi.hoisted(()=>({user:null as {id:string}|null,loading:false}));
vi.mock('../src/hooks/useAuth',()=>({useAuth:()=>({user:mocks.user,loading:mocks.loading})}));
vi.mock('../src/components/layout/Layout',()=>({Layout:({children}:{children:React.ReactNode})=><div>{children}</div>}));
vi.mock('../src/pages/Dashboard',()=>({Dashboard:()=><h1>Writing dashboard</h1>}));
vi.mock('../src/pages/MyBooks',()=>({MyBooks:()=><h1>My Books library</h1>}));

function Location(){const location=useLocation();return <p>Current route {location.pathname}{location.search}</p>;}
function renderPath(path:string){return render(<MemoryRouter initialEntries={[path]}><Location/><AppRoutes/></MemoryRouter>);}

beforeEach(()=>{mocks.user=null;mocks.loading=false;});
afterEach(cleanup);

it('sends signed-out visitors from /workspace to the login page',async()=>{
 renderPath('/workspace');
 expect(await screen.findByRole('heading',{name:/Welcome back/})).toBeTruthy();
 expect(screen.getByText('Current route /auth/login')).toBeTruthy();
});

it('sends signed-in authors from /workspace to the dashboard',async()=>{
 mocks.user={id:'author'};
 renderPath('/workspace');
 expect(await screen.findByRole('heading',{name:'Writing dashboard'})).toBeTruthy();
 expect(screen.getByText('Current route /dashboard')).toBeTruthy();
});

it('keeps signed-out /dashboard and /books redirects aligned with /workspace',async()=>{
 renderPath('/dashboard');
 expect(await screen.findByRole('heading',{name:/Welcome back/})).toBeTruthy();
 expect(screen.getByText('Current route /auth/login')).toBeTruthy();
 cleanup();
 renderPath('/books');
 expect(await screen.findByRole('heading',{name:/Welcome back/})).toBeTruthy();
 expect(screen.getByText('Current route /auth/login')).toBeTruthy();
});

it('redirects nested /workspace paths the same way as /workspace',async()=>{
 renderPath('/workspace/books');
 expect(await screen.findByRole('heading',{name:/Welcome back/})).toBeTruthy();
 expect(screen.getByText('Current route /auth/login')).toBeTruthy();
 cleanup();
 mocks.user={id:'author'};
 renderPath('/workspace/books');
 expect(await screen.findByRole('heading',{name:'Writing dashboard'})).toBeTruthy();
 expect(screen.getByText('Current route /dashboard')).toBeTruthy();
});

it('shows a recoverable page for unknown routes instead of a blank screen',async()=>{
 renderPath('/this-route-does-not-exist');
 expect(await screen.findByRole('heading',{name:'This page is not in PubléStudio.'})).toBeTruthy();
 expect(screen.getByRole('link',{name:'Go to home'})).toBeTruthy();
 expect(screen.getByRole('link',{name:'Help Center'})).toBeTruthy();
 expect(screen.getByRole('link',{name:'Sign in'})).toBeTruthy();
});

it('sends a signed-in author from an unknown route back to the dashboard',async()=>{
 mocks.user={id:'author'};
 renderPath('/missing-page');
 expect(await screen.findByRole('heading',{name:'This page is not in PubléStudio.'})).toBeTruthy();
 expect(screen.getByRole('link',{name:'Open dashboard'})).toBeTruthy();
 expect(screen.queryByRole('link',{name:'Sign in'})).toBeNull();
});

it('aliases /login and /signup to the real auth pages',async()=>{
 renderPath('/login');
 expect(await screen.findByRole('heading',{name:/Welcome back/})).toBeTruthy();
 expect(screen.getByText('Current route /auth/login')).toBeTruthy();
 cleanup();
 renderPath('/signup');
 expect(await screen.findByRole('heading',{name:'Create your account to start writing'})).toBeTruthy();
 expect(screen.getByText('Current route /auth/signup')).toBeTruthy();
});
