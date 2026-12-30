import React from 'react';
import { BrowserRouter as Router, Route } from 'react-router-dom';
import Header from './components/Header';
import Footer from './components/Footer';
import Homepage from './components/Homepage';
import PostView from './components/PostView';
import AboutPage from './components/About';
import ContactForm from './components/ContactForm';

const App = () => {
  return (
    <Router>
      <Header title='My Blog' navItems={['Home', 'About', 'Contact']} />
      <main className='p-4'>
        <Route path='/' exact component={Homepage} />
        <Route path='/post/:id' component={PostView} />
        <Route path='/about' component={AboutPage} />
        <Route path='/contact' component={ContactForm} />
      </main>
      <Footer />
    </Router>
  );
};

export default App;